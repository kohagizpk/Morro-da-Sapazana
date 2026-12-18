//! 1.1e.3 · Áudio da Live no Windows: o medidor do ZIP de teste (feature
//! `diagnostico-teste`) e, no app instalado, o som do aplicativo escolhido (2.5b).
//!
//! Usa a captura por processo do WASAPI (`ActivateAudioInterfaceAsync` com
//! `VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK` e
//! `PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE`): entra só o processo
//! escolhido e os que ele abriu. Nunca a mistura da saída, nem o modo que
//! exclui o Sapazana de todo o resto do sistema. O áudio fica neste processo:
//! só o nível agregado sai daqui. Nada é gravado, enviado ou tocado.
//!
//! A Microsoft indica o build 20348 ou mais novo. O suporte real é conferido
//! pela própria ativação: se o Windows recusar, a medição não começa.

pub mod regras;

use crate::diagnostico_midia::{quadro, Envio};
use regras::{candidatos, conferir, nivel, Candidato, Identidade, Processo, Sessao};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use windows::core::{implement, Interface, Ref, HRESULT, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, WAIT_OBJECT_0};
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::StructuredStorage::{PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, BLOB, CLSCTX_ALL, COINIT_MULTITHREADED};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{
    CreateEventW, GetProcessTimes, OpenProcess, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION,
    PROCESS_SYNCHRONIZE,
};
use windows::Win32::System::Variant::VT_BLOB;

const TAXA: u32 = 48_000;
const CANAIS: u16 = 2;
const JANELA: Duration = Duration::from_millis(100);
/// Blocos de 20 ms para a trilha da Live (1.1e.4a).
const BLOCO_AMOSTRAS: usize = TAXA as usize / 50 * CANAIS as usize;
const PRAZO_ATIVACAO: Duration = Duration::from_secs(5);

// ── Retratos do sistema ─────────────────────────────────────────────────────

/// Fecha o HANDLE ao sair do escopo.
struct Alca(HANDLE);
impl Drop for Alca {
    fn drop(&mut self) {
        // SAFETY: a alça foi aberta por nós e é fechada uma única vez.
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

fn criado_em(processo: HANDLE) -> Option<u64> {
    let (mut c, mut e, mut k, mut u) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
    // SAFETY: ponteiros para variáveis locais válidas.
    unsafe { GetProcessTimes(processo, &mut c, &mut e, &mut k, &mut u) }.ok()?;
    Some((u64::from(c.dwHighDateTime) << 32) | u64::from(c.dwLowDateTime))
}

fn abrir(pid: u32) -> Option<Alca> {
    // SAFETY: só pede consulta limitada e espera; a alça é fechada pelo Drop.
    unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE, false, pid) }.ok().map(Alca)
}

/// PID, pai, horário de criação e nome do executável de cada processo.
fn processos() -> Result<Vec<Processo>, &'static str> {
    // SAFETY: retrato do sistema; a alça é fechada pelo Drop.
    let retrato = Alca(unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }.map_err(|_| "sem-processos")?);
    let mut item = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    let mut lista = Vec::new();
    // SAFETY: `item` tem o tamanho certo em dwSize.
    let mut ok = unsafe { Process32FirstW(retrato.0, &mut item) }.is_ok();
    while ok {
        let fim = item.szExeFile.iter().position(|&c| c == 0).unwrap_or(item.szExeFile.len());
        let pid = item.th32ProcessID;
        lista.push(Processo {
            pid,
            pai: item.th32ParentProcessID,
            criado: abrir(pid).and_then(|a| criado_em(a.0)),
            nome: String::from_utf16_lossy(&item.szExeFile[..fim]),
        });
        // SAFETY: idem.
        ok = unsafe { Process32NextW(retrato.0, &mut item) }.is_ok();
    }
    Ok(lista)
}

/// Sessões de áudio abertas (tocando ou em pausa) em todas as saídas ativas.
fn sessoes() -> windows::core::Result<Vec<Sessao>> {
    let mut lista = Vec::new();
    // SAFETY: chamadas COM numa thread já inicializada (ver Com).
    unsafe {
        let enumerador: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let saidas = enumerador.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        for i in 0..saidas.GetCount()? {
            let gerente: IAudioSessionManager2 = saidas.Item(i)?.Activate(CLSCTX_ALL, None)?;
            let todas = gerente.GetSessionEnumerator()?;
            for j in 0..todas.GetCount()? {
                let Ok(sessao) = todas.GetSession(j).and_then(|s| s.cast::<IAudioSessionControl2>()) else { continue };
                if sessao.GetState().is_ok_and(|e| e == AudioSessionStateExpired) {
                    continue;
                }
                let Ok(pid) = sessao.GetProcessId() else { continue };
                lista.push(Sessao { pid, sons_do_sistema: sessao.IsSystemSoundsSession() == HRESULT(0) });
            }
        }
    }
    Ok(lista)
}

/// COM no modo multithread enquanto o valor existir.
struct Com;
impl Com {
    fn iniciar() -> Result<Self, &'static str> {
        // SAFETY: pareado com CoUninitialize no Drop, na mesma thread.
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.ok().map(|_| Com).map_err(|_| "sem-com")
    }
}
impl Drop for Com {
    fn drop(&mut self) {
        // SAFETY: CoInitializeEx teve sucesso nesta thread.
        unsafe { CoUninitialize() }
    }
}

fn listar() -> Result<Vec<Candidato>, &'static str> {
    let _com = Com::iniciar()?;
    let sessoes = sessoes().map_err(|_| "sem-sessoes")?;
    Ok(candidatos(&sessoes, &processos()?, std::process::id()))
}

// ── Ativação da captura por processo ────────────────────────────────────────

#[implement(IActivateAudioInterfaceCompletionHandler)]
struct AoAtivar(Mutex<Option<mpsc::Sender<()>>>);

impl IActivateAudioInterfaceCompletionHandler_Impl for AoAtivar_Impl {
    fn ActivateCompleted(&self, _: Ref<IActivateAudioInterfaceAsyncOperation>) -> windows::core::Result<()> {
        if let Some(aviso) = self.0.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let _ = aviso.send(());
        }
        Ok(())
    }
}

/// Pede ao Windows um cliente de áudio que recebe só a árvore do `pid`.
fn ativar(pid: u32) -> Result<IAudioClient, &'static str> {
    let mut parametros = AUDIOCLIENT_ACTIVATION_PARAMS {
        ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
        Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
            ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                TargetProcessId: pid,
                ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
            },
        },
    };
    // O BLOB aponta para parâmetros emprestados na pilha. O Drop de
    // PROPVARIANT chamaria PropVariantClear nessa memória não alocada pelo COM.
    let blob = std::mem::ManuallyDrop::new(PROPVARIANT {
        Anonymous: PROPVARIANT_0 {
            Anonymous: std::mem::ManuallyDrop::new(PROPVARIANT_0_0 {
                vt: VT_BLOB,
                wReserved1: 0,
                wReserved2: 0,
                wReserved3: 0,
                Anonymous: PROPVARIANT_0_0_0 {
                    blob: BLOB {
                        cbSize: std::mem::size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32,
                        pBlobData: (&mut parametros as *mut AUDIOCLIENT_ACTIVATION_PARAMS).cast(),
                    },
                },
            }),
        },
    });
    let (aviso, pronto) = mpsc::channel();
    let ao_ativar: IActivateAudioInterfaceCompletionHandler = AoAtivar(Mutex::new(Some(aviso))).into();
    // SAFETY: `parametros` e `blob` vivem até o fim da função, depois da
    // espera; o Windows copia os parâmetros durante a ativação.
    let operacao = unsafe {
        ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, &IAudioClient::IID, Some(&*blob), &ao_ativar)
    }
    .map_err(|_| "sem-suporte")?;
    pronto.recv_timeout(PRAZO_ATIVACAO).map_err(|_| "sem-suporte")?;
    let mut resultado = HRESULT(0);
    let mut cliente = None;
    // SAFETY: a operação terminou (ActivateCompleted foi chamado).
    unsafe { operacao.GetActivateResult(&mut resultado, &mut cliente) }.map_err(|_| "sem-suporte")?;
    resultado.ok().map_err(|_| "sem-suporte")?;
    cliente.ok_or("sem-suporte")?.cast().map_err(|_| "sem-suporte")
}

// ── Medição ─────────────────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Leitura {
    pub ativa: bool,
    pub rms: f32,
    pub pico: f32,
    pub motivo: Option<&'static str>,
}

fn travar<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

pub struct Medicao {
    leitura: Arc<Mutex<Leitura>>,
    parar: Arc<AtomicBool>,
    fio: Mutex<Option<JoinHandle<()>>>,
}

impl Medicao {
    /// Com `envio`, cada bloco de 20 ms segue para a ponte. O Windows já
    /// separa a árvore do processo; o processo é conferido a cada pacote.
    pub fn iniciar(alvo: &Identidade, envio: Option<Envio>) -> Result<Self, &'static str> {
        let leitura = Arc::new(Mutex::new(Leitura { ativa: true, ..Leitura::default() }));
        let parar = Arc::new(AtomicBool::new(false));
        let (resposta, inicio) = mpsc::channel();
        let (l, p, alvo) = (leitura.clone(), parar.clone(), alvo.clone());
        let fio = thread::spawn(move || {
            let preparar = || -> Result<_, &'static str> {
                let com = Com::iniciar()?;
                // Segura o processo aberto: enquanto a alça existir, o PID não
                // pode ser dado a outro programa.
                let processo = abrir(alvo.pid).ok_or("fonte-sumiu")?;
                if criado_em(processo.0) != Some(alvo.criado) {
                    return Err("fonte-mudou");
                }
                conferir(&alvo, &processos()?, std::process::id())?;
                let captura = Captura::abrir(alvo.pid)?;
                Ok((com, processo, captura))
            };
            match preparar() {
                Ok((_com, processo, captura)) => {
                    let _ = resposta.send(Ok(()));
                    let motivo = captura.medir(&processo, &l, &p, envio);
                    let mut leitura = travar(&l);
                    leitura.ativa = false;
                    leitura.motivo = motivo;
                    (leitura.rms, leitura.pico) = (0.0, 0.0);
                    // `captura` é parada e liberada antes de `_com`.
                }
                Err(motivo) => {
                    travar(&l).ativa = false;
                    let _ = resposta.send(Err(motivo));
                }
            }
        });
        let medicao = Medicao { leitura, parar, fio: Mutex::new(Some(fio)) };
        inicio.recv().unwrap_or(Err("erro"))?;
        Ok(medicao)
    }

    pub fn leitura(&self) -> Leitura {
        *travar(&self.leitura)
    }

    /// Para e espera a thread liberar a captura.
    pub fn parar(&self) {
        self.parar.store(true, Ordering::SeqCst);
        if let Some(fio) = travar(&self.fio).take() {
            let _ = fio.join();
        }
        let mut l = travar(&self.leitura);
        if l.ativa {
            *l = Leitura::default();
        }
    }
}

impl Drop for Medicao {
    fn drop(&mut self) {
        self.parar();
    }
}

struct Captura {
    cliente: IAudioClient,
    leitor: IAudioCaptureClient,
    evento: Alca,
}

impl Captura {
    fn abrir(pid: u32) -> Result<Self, &'static str> {
        let cliente = ativar(pid)?;
        // A captura por processo não informa o formato: pedimos PCM 16 bits,
        // como a amostra da Microsoft, e o Windows converte.
        let formato = WAVEFORMATEX {
            wFormatTag: WAVE_FORMAT_PCM as u16,
            nChannels: CANAIS,
            nSamplesPerSec: TAXA,
            nAvgBytesPerSec: TAXA * u32::from(CANAIS) * 2,
            nBlockAlign: CANAIS * 2,
            wBitsPerSample: 16,
            cbSize: 0,
        };
        // SAFETY: chamadas COM com estruturas locais válidas; o evento é
        // fechado pelo Drop de Alca depois do cliente.
        unsafe {
            cliente
                .Initialize(
                    AUDCLNT_SHAREMODE_SHARED,
                    AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
                    200_000,
                    0,
                    &formato,
                    None,
                )
                .map_err(|_| "sem-suporte")?;
            let evento = Alca(CreateEventW(None, false, false, PCWSTR::null()).map_err(|_| "erro")?);
            cliente.SetEventHandle(evento.0).map_err(|_| "sem-suporte")?;
            let leitor: IAudioCaptureClient = cliente.GetService().map_err(|_| "sem-suporte")?;
            cliente.Start().map_err(|_| "sem-suporte")?;
            Ok(Captura { cliente, leitor, evento })
        }
    }

    /// Mede até parar ou perder a fonte. Silêncio (sem pacotes ou pacotes
    /// marcados como silenciosos) é nível zero, não encerramento.
    fn medir(&self, processo: &Alca, leitura: &Mutex<Leitura>, parar: &AtomicBool, mut envio: Option<Envio>) -> Option<&'static str> {
        let mut amostras: Vec<f32> = Vec::with_capacity(TAXA as usize / 5 * usize::from(CANAIS));
        let (mut bloco, mut seq) = (Vec::with_capacity(BLOCO_AMOSTRAS * 4), 0u64);
        let mut janela = Instant::now();
        loop {
            if parar.load(Ordering::SeqCst) {
                return None;
            }
            // SAFETY: alças válidas enquanto `self` e `processo` existem.
            unsafe {
                if WaitForSingleObject(processo.0, 0) == WAIT_OBJECT_0 {
                    return Some("fonte-sumiu");
                }
                let _ = WaitForSingleObject(self.evento.0, 50);
                loop {
                    // Fonte encerrada: os pacotes seguintes não são lidos.
                    if WaitForSingleObject(processo.0, 0) == WAIT_OBJECT_0 {
                        return Some("fonte-sumiu");
                    }
                    match self.leitor.GetNextPacketSize() {
                        Ok(0) => break,
                        Ok(_) => {}
                        Err(_) => return Some("captura-sumiu"),
                    }
                    let (mut dados, mut quadros, mut marcas) = (std::ptr::null_mut(), 0u32, 0u32);
                    if self.leitor.GetBuffer(&mut dados, &mut quadros, &mut marcas, None, None).is_err() {
                        return Some("captura-sumiu");
                    }
                    let total = quadros as usize * usize::from(CANAIS);
                    let novas = amostras.len();
                    if marcas & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0 || dados.is_null() {
                        amostras.extend(std::iter::repeat_n(0.0, total));
                    } else {
                        let pcm = std::slice::from_raw_parts(dados.cast::<i16>(), total);
                        amostras.extend(pcm.iter().map(|&a| f32::from(a) / 32_768.0));
                    }
                    if self.leitor.ReleaseBuffer(quadros).is_err() {
                        return Some("captura-sumiu");
                    }
                    if let Some(enviar) = envio.as_mut() {
                        for a in &amostras[novas..] {
                            bloco.extend_from_slice(&a.to_le_bytes());
                            if bloco.len() == BLOCO_AMOSTRAS * 4 {
                                seq += 1;
                                if !enviar(quadro(seq, &bloco)) {
                                    return Some("ponte-fechou");
                                }
                                bloco.clear();
                            }
                        }
                    }
                }
            }
            if janela.elapsed() >= JANELA {
                let (rms, pico) = nivel(&amostras);
                let mut l = travar(leitura);
                (l.rms, l.pico) = (rms, pico);
                drop(l);
                amostras.clear();
                janela = Instant::now();
            }
        }
    }
}

impl Drop for Captura {
    fn drop(&mut self) {
        // SAFETY: cliente iniciado em `abrir`.
        unsafe {
            let _ = self.cliente.Stop();
        }
    }
}

// ── Comandos do Tauri ───────────────────────────────────────────────────────

pub mod comandos {
    use super::*;
    use serde_json::{json, Value};
    use tauri::ipc::{Channel, InvokeResponseBody};
    use tauri::{Manager, Webview};

    #[derive(Default)]
    pub struct Estado {
        opcoes: Mutex<Vec<Option<Identidade>>>,
        medicao: Mutex<Option<Medicao>>,
    }

    fn validar(webview: &Webview) -> Result<(), String> {
        // ZIP de teste: a origem conferida pelo diagnóstico. App instalado
        // (2.5b): a janela principal com a interface empacotada.
        #[cfg(feature = "diagnostico-teste")]
        let valida = crate::diagnostico_midia::contexto_valido(webview);
        #[cfg(not(feature = "diagnostico-teste"))]
        let valida = crate::janela_do_app(webview);
        if valida {
            Ok(())
        } else {
            Err("origem-invalida".into())
        }
    }

    /// A interface recebe só a posição na lista, o nome do executável e a
    /// recusa. Nunca PIDs ou títulos de janela.
    #[tauri::command]
    pub async fn audio_live_listar(webview: Webview) -> Result<Value, String> {
        validar(&webview)?;
        // Thread própria: o COM fica isolado das threads do Tauri.
        let lista = thread::spawn(listar).join().unwrap_or(Err("erro")).map_err(str::to_owned)?;
        let estado = webview.state::<Estado>();
        *travar(&estado.opcoes) = lista.iter().map(|c| c.identidade.clone()).collect();
        Ok(json!(lista
            .iter()
            .enumerate()
            .map(|(i, c)| json!({ "opcao": i, "nome": c.nome, "recusa": c.recusa }))
            .collect::<Vec<_>>()))
    }

    #[tauri::command]
    pub async fn audio_live_iniciar(webview: Webview, opcao: usize) -> Result<(), String> {
        ligar(&webview, opcao, None)
    }

    /// 1.1e.4a · Mede e entrega os blocos à WebView.
    #[tauri::command]
    pub async fn audio_live_transmitir(webview: Webview, opcao: usize, canal: Channel) -> Result<(), String> {
        ligar(&webview, opcao, Some(Box::new(move |b| canal.send(InvokeResponseBody::Raw(b)).is_ok())))
    }

    fn ligar(webview: &Webview, opcao: usize, envio: Option<Envio>) -> Result<(), String> {
        validar(webview)?;
        let estado = webview.state::<Estado>();
        let alvo = travar(&estado.opcoes).get(opcao).cloned().ok_or("opcao-invalida")?.ok_or("opcao-invalida")?;
        let mut atual = travar(&estado.medicao);
        if let Some(antiga) = atual.take() {
            antiga.parar();
        }
        *atual = Some(Medicao::iniciar(&alvo, envio).map_err(str::to_owned)?);
        Ok(())
    }

    #[tauri::command]
    pub fn audio_live_estado(webview: Webview) -> Result<Value, String> {
        validar(&webview)?;
        let estado = webview.state::<Estado>();
        let l = travar(&estado.medicao).as_ref().map(Medicao::leitura).unwrap_or_default();
        Ok(json!({ "ativa": l.ativa, "rms": l.rms, "pico": l.pico, "motivo": l.motivo }))
    }

    #[tauri::command]
    pub fn audio_live_parar(webview: Webview) {
        parar_tudo(&webview);
    }

    /// Também chamado a cada carregamento de página (recarregar, navegar).
    pub fn parar_tudo<R: tauri::Runtime>(webview: &Webview<R>) {
        if let Some(estado) = webview.try_state::<Estado>() {
            if let Some(m) = travar(&estado.medicao).take() {
                m.parar();
            }
            travar(&estado.opcoes).clear();
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Só com `--ignored`, no Windows ou no Wine: lê processos e sessões de
    /// verdade e tenta a ativação para o próprio teste, sem iniciar captura.
    /// Mostra contagens e códigos, nunca nomes.
    #[test]
    #[ignore]
    fn sonda_do_sistema() {
        let processos = processos().expect("lista de processos");
        assert!(processos.iter().any(|p| p.pid == std::process::id()));
        let com = Com::iniciar();
        println!("processos={} com={}", processos.len(), com.is_ok());
        match listar() {
            Ok(lista) => println!("sessoes-listadas={}", lista.len()),
            Err(codigo) => println!("listar={codigo}"),
        }
        match ativar(std::process::id()) {
            Ok(_) => println!("ativacao=ok"),
            Err(codigo) => println!("ativacao={codigo}"),
        }
    }
}
