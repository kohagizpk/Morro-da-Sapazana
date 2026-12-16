//! 1.1e.2 · Medidor do áudio candidato da Live (Linux, só desenvolvimento).
//!
//! Usa as ferramentas que acompanham o PipeWire (`pw-dump`, `pw-cat`,
//! `pw-link`), chamadas sem shell e com argumentos numéricos. A captura nasce
//! sem ligação automática e recebe somente as portas do fluxo escolhido, por
//! isso nunca cai na mistura dos fones. O áudio fica neste processo: só o
//! nível agregado (RMS e pico) sai daqui. Nada é gravado ou registrado.

use serde_json::Value;
use std::io::Read;
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

pub const NOME_CAPTURA: &str = "sapazana-diagnostico-live";
const TAXA: usize = 48_000;
const JANELA_QUADROS: usize = TAXA / 10; // 100 ms, estéreo
const INTERVALO_CONFERENCIA: Duration = Duration::from_millis(500);
// Processos que fazem mistura ou roteamento do sistema, não são aplicativos.
const MISTURADORES: [&str; 4] = ["pipewire", "pipewire-pulse", "wireplumber", "pw-loopback"];

/// Variáveis para falar com um PipeWire isolado nos testes; `None` usa a sessão atual.
#[derive(Clone, Default)]
pub struct Ambiente(pub Option<Vec<(String, String)>>);

impl Ambiente {
    fn comando(&self, programa: &str) -> Command {
        let mut c = Command::new(programa);
        if let Some(vars) = &self.0 {
            c.env_clear().envs(vars.iter().map(|(k, v)| (k, v)));
        }
        c.stdin(Stdio::null()).stderr(Stdio::null());
        c
    }

    pub fn dump(&self) -> Result<Value, &'static str> {
        let saida = self.comando("pw-dump").output().map_err(|_| "sem-pipewire")?;
        if !saida.status.success() {
            return Err("sem-pipewire");
        }
        serde_json::from_slice(&saida.stdout).map_err(|_| "sem-pipewire")
    }

    fn ligar(&self, saida: u32, entrada: u32) -> bool {
        self.comando("pw-link")
            .args([saida.to_string(), entrada.to_string()])
            .stdout(Stdio::null())
            .status()
            .is_ok_and(|s| s.success())
    }
}

// ── Leitura do grafo (pura, testável com JSON sintético) ────────────────────

fn props(o: &Value) -> &Value {
    &o["info"]["props"]
}

fn num(v: &Value) -> Option<u64> {
    v.as_u64().or_else(|| v.as_str()?.parse().ok())
}

fn tipo(o: &Value, nome: &str) -> bool {
    o["type"].as_str() == Some(nome)
}

const NO: &str = "PipeWire:Interface:Node";
const PORTA: &str = "PipeWire:Interface:Port";
const LIGACAO: &str = "PipeWire:Interface:Link";
const CLIENTE: &str = "PipeWire:Interface:Client";

/// Quem o fluxo é. O `object.serial` não é reaproveitado, ao contrário do id.
#[derive(Clone, Debug, PartialEq)]
pub struct Identidade {
    pub serial: u64,
    pub pid: Option<u32>,
    pub nome: String,
}

#[derive(Clone, Debug)]
pub struct Candidato {
    pub identidade: Identidade,
    pub portas: Vec<(u32, String)>,
    pub recusa: Option<&'static str>,
}

/// Portas de saída de áudio de um nó, com o canal (FL, FR, MONO...).
fn portas(objetos: &[Value], no: u32, direcao: &str) -> Vec<(u32, String)> {
    objetos
        .iter()
        .filter(|o| tipo(o, PORTA))
        .filter(|o| num(&props(o)["node.id"]) == Some(no as u64))
        .filter(|o| props(o)["port.direction"].as_str() == Some(direcao))
        .filter(|o| props(o)["port.monitor"].as_bool() != Some(true))
        .filter_map(|o| {
            let canal = props(o)["audio.channel"].as_str().unwrap_or("MONO").to_owned();
            Some((o["id"].as_u64()? as u32, canal))
        })
        .collect()
}

/// Processo dono do nó. Fluxos via Pulse trazem o pid no próprio nó; nos
/// nativos vale o `pipewire.sec.pid` do cliente, conferido pelo PipeWire.
fn pid_de(objetos: &[Value], no: &Value) -> Option<u32> {
    num(&props(no)["application.process.id"])
        .or_else(|| {
            let cliente = num(&props(no)["client.id"])?;
            let c = objetos.iter().find(|o| tipo(o, CLIENTE) && o["id"].as_u64() == Some(cliente))?;
            num(&props(c)["pipewire.sec.pid"])
        })
        .map(|v| v as u32)
}

/// Nome curto para a escolha local; nunca o título da mídia (`media.name`).
fn nome_de(p: &Value) -> String {
    let binario = p["application.process.binary"].as_str().unwrap_or("");
    let nome = p["application.name"].as_str().filter(|n| !n.trim().is_empty()).unwrap_or(binario);
    nome.chars().filter(|c| !c.is_control()).take(48).collect()
}

/// Fluxos de reprodução de aplicativos. `do_sapazana(pid)` diz se o processo
/// é o Sapazana ou um subprocesso dele (`None`: não dá para saber).
/// Fluxos do Sapazana nem aparecem; os duvidosos aparecem recusados.
pub fn candidatos(dump: &Value, do_sapazana: impl Fn(u32) -> Option<bool>) -> Vec<Candidato> {
    let Some(objetos) = dump.as_array() else { return Vec::new() };
    objetos
        .iter()
        .filter(|o| tipo(o, NO) && props(o)["media.class"].as_str() == Some("Stream/Output/Audio"))
        .filter_map(|o| {
            let p = props(o);
            let id = o["id"].as_u64()? as u32;
            let serial = num(&p["object.serial"])?;
            let pid = pid_de(objetos, o);
            let dono = pid.map(&do_sapazana);
            if dono == Some(Some(true)) {
                return None;
            }
            let binario = p["application.process.binary"].as_str().unwrap_or("");
            let nome = nome_de(p);
            let portas = portas(objetos, id, "out");
            let recusa = if pid.is_none() || dono == Some(None) {
                Some("processo-desconhecido")
            } else if MISTURADORES.contains(&binario) || !p["node.link-group"].is_null() {
                Some("mistura-do-sistema")
            } else if portas.is_empty() {
                Some("sem-portas")
            } else {
                None
            };
            Some(Candidato { identidade: Identidade { serial, pid, nome }, portas, recusa })
        })
        .collect()
}

/// Liga canal a canal. Fonte mono vai para os dois lados; de fontes com mais
/// canais, só FL e FR são medidos.
fn pares(fonte: &[(u32, String)], captura: &[(u32, String)]) -> Option<Vec<(u32, u32)>> {
    let entrada = |canal: &str| captura.iter().find(|(_, c)| c == canal).map(|(id, _)| *id);
    let (fl, fr) = (entrada("FL")?, entrada("FR")?);
    if let [(unica, _)] = fonte {
        return Some(vec![(*unica, fl), (*unica, fr)]);
    }
    let saida = |canal: &str| fonte.iter().find(|(_, c)| c == canal).map(|(id, _)| *id);
    Some(vec![(saida("FL")?, fl), (saida("FR")?, fr)])
}

fn no_da_captura(objetos: &[Value], pid: u32) -> Option<&Value> {
    objetos
        .iter()
        .find(|o| tipo(o, NO) && props(o)["node.name"].as_str() == Some(NOME_CAPTURA) && pid_de(objetos, o) == Some(pid))
}

/// Confere, num retrato do grafo, que a captura ainda escuta só a fonte certa.
pub fn conferir(dump: &Value, alvo: &Identidade, pid_captura: u32) -> Result<(), &'static str> {
    let objetos = dump.as_array().ok_or("sem-pipewire")?;
    let fonte = objetos
        .iter()
        .find(|o| tipo(o, NO) && num(&props(o)["object.serial"]) == Some(alvo.serial))
        .ok_or("fonte-sumiu")?;
    if pid_de(objetos, fonte) != alvo.pid || nome_de(props(fonte)) != alvo.nome {
        return Err("fonte-mudou");
    }
    let captura = no_da_captura(objetos, pid_captura).ok_or("captura-sumiu")?;
    let (id_fonte, id_captura) = (fonte["id"].as_u64(), captura["id"].as_u64());
    let mut ligadas = 0;
    for l in objetos.iter().filter(|o| tipo(o, LIGACAO)) {
        if l["info"]["input-node-id"].as_u64() == id_captura {
            if l["info"]["output-node-id"].as_u64() != id_fonte {
                return Err("ligacao-estranha");
            }
            ligadas += 1;
        }
    }
    if ligadas == 0 {
        return Err("sem-ligacao");
    }
    Ok(())
}

// ── Medição ─────────────────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Leitura {
    pub ativa: bool,
    pub rms: f32,
    pub pico: f32,
    pub motivo: Option<&'static str>,
    /// Só nos testes: amplitude em 440 Hz e 880 Hz na última janela.
    #[cfg(test)]
    pub tons: [f32; 2],
}

pub fn nivel(amostras: &[f32]) -> (f32, f32) {
    if amostras.is_empty() {
        return (0.0, 0.0);
    }
    let soma: f32 = amostras.iter().map(|a| a * a).sum();
    let pico = amostras.iter().fold(0.0f32, |m, a| m.max(a.abs()));
    ((soma / amostras.len() as f32).sqrt(), pico)
}

#[cfg(test)]
pub fn amplitude(amostras_mono: &[f32], freq: f32) -> f32 {
    let w = 2.0 * std::f32::consts::PI * freq / TAXA as f32;
    let c = 2.0 * w.cos();
    let (mut a, mut b) = (0.0f32, 0.0f32);
    for x in amostras_mono {
        (a, b) = (x + c * a - b, a);
    }
    (a * a + b * b - c * a * b).max(0.0).sqrt() * 2.0 / amostras_mono.len() as f32
}

pub struct Medicao {
    filho: Arc<Mutex<Child>>,
    leitura: Arc<Mutex<Leitura>>,
}

fn travar<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn encerrar(filho: &Mutex<Child>, leitura: &Mutex<Leitura>, motivo: Option<&'static str>) {
    let mut l = travar(leitura);
    if l.ativa {
        l.ativa = false;
        l.motivo = motivo;
        l.rms = 0.0;
        l.pico = 0.0;
    }
    drop(l);
    let mut f = travar(filho);
    let _ = f.kill();
    let _ = f.wait();
}

impl Medicao {
    /// `do_sapazana` repete a checagem da lista no momento de ligar.
    pub fn iniciar(amb: &Ambiente, alvo: &Identidade, do_sapazana: impl Fn(u32) -> Option<bool>) -> Result<Self, &'static str> {
        let escolhido = |dump: &Value| -> Result<Candidato, &'static str> {
            let c = candidatos(dump, &do_sapazana)
                .into_iter()
                .find(|c| c.identidade.serial == alvo.serial)
                .ok_or("fonte-sumiu")?;
            if c.identidade != *alvo {
                return Err("fonte-mudou");
            }
            c.recusa.map_or(Ok(c), Err)
        };
        escolhido(&amb.dump()?)?;

        let mut filho = amb
            .comando("pw-cat")
            .args(["--record", "--raw", "--format", "f32", "--channels", "2", "--rate", "48000", "--target", "0"])
            .args(["-P", &format!("{{ node.name = {NOME_CAPTURA} node.autoconnect = false node.dont-reconnect = true }}")])
            .arg("-")
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|_| "sem-pipewire")?;
        let pid = filho.id();
        let saida = filho.stdout.take();
        let filho = Arc::new(Mutex::new(filho));
        let leitura = Arc::new(Mutex::new(Leitura { ativa: true, ..Leitura::default() }));
        let medicao = Medicao { filho, leitura };

        // Espera a captura aparecer, liga só a fonte e confere o resultado.
        let limite = Instant::now() + Duration::from_secs(3);
        let ligacoes = loop {
            let dump = amb.dump()?;
            let captura = dump.as_array().and_then(|objs| {
                let no = no_da_captura(objs, pid)?;
                Some(portas(objs, no["id"].as_u64()? as u32, "in"))
            });
            if let Some(entradas) = captura.filter(|p| p.len() >= 2) {
                break pares(&escolhido(&dump)?.portas, &entradas).ok_or("canais")?;
            }
            if Instant::now() > limite {
                return Err("captura-nao-abriu");
            }
            thread::sleep(Duration::from_millis(50));
        };
        for (s, e) in ligacoes {
            if !amb.ligar(s, e) {
                return Err("ligacao-falhou");
            }
        }
        // Os ids podem ter sido reaproveitados entre o retrato e a ligação.
        conferir(&amb.dump()?, alvo, pid)?;

        if let Some(saida) = saida {
            let (f, l) = (medicao.filho.clone(), medicao.leitura.clone());
            thread::spawn(move || ler(saida, &f, &l));
        }
        let (f, l, amb, alvo) = (medicao.filho.clone(), medicao.leitura.clone(), amb.clone(), alvo.clone());
        thread::spawn(move || loop {
            thread::sleep(INTERVALO_CONFERENCIA);
            if !travar(&l).ativa {
                break;
            }
            if let Err(motivo) = amb.dump().and_then(|d| conferir(&d, &alvo, pid)) {
                encerrar(&f, &l, Some(motivo));
                break;
            }
        });
        Ok(medicao)
    }

    pub fn leitura(&self) -> Leitura {
        *travar(&self.leitura)
    }

    pub fn parar(&self) {
        encerrar(&self.filho, &self.leitura, None);
    }
}

impl Drop for Medicao {
    fn drop(&mut self) {
        self.parar();
    }
}

fn ler(mut saida: ChildStdout, filho: &Mutex<Child>, leitura: &Mutex<Leitura>) {
    let mut bytes = vec![0u8; JANELA_QUADROS * 2 * 4];
    let mut amostras = vec![0f32; JANELA_QUADROS * 2];
    while saida.read_exact(&mut bytes).is_ok() {
        for (a, b) in amostras.iter_mut().zip(bytes.chunks_exact(4)) {
            *a = f32::from_le_bytes([b[0], b[1], b[2], b[3]]);
        }
        let (rms, pico) = nivel(&amostras);
        let mut l = travar(leitura);
        if !l.ativa {
            return;
        }
        (l.rms, l.pico) = (rms, pico);
        #[cfg(test)]
        {
            let esquerdo: Vec<f32> = amostras.iter().step_by(2).copied().collect();
            l.tons = [amplitude(&esquerdo, 440.0), amplitude(&esquerdo, 880.0)];
        }
    }
    encerrar(filho, leitura, Some("captura-sumiu"));
}

/// O processo `pid` é `raiz` ou descende dela? `None` se não der para saber.
pub fn descende_de(pid: u32, raiz: u32) -> Option<bool> {
    let mut atual = pid;
    for _ in 0..64 {
        if atual == raiz {
            return Some(true);
        }
        if atual <= 1 {
            return Some(false);
        }
        let stat = std::fs::read_to_string(format!("/proc/{atual}/stat")).ok()?;
        let resto = stat.get(stat.rfind(')')? + 2..)?;
        atual = resto.split(' ').nth(1)?.parse().ok()?;
    }
    None
}

// ── Comandos do Tauri ───────────────────────────────────────────────────────

#[cfg(all(dev, target_os = "linux"))]
pub mod comandos {
    use super::*;
    use serde_json::json;
    use tauri::{Manager, Webview};

    #[derive(Default)]
    pub struct Estado {
        opcoes: Mutex<Vec<Identidade>>,
        medicao: Mutex<Option<Medicao>>,
    }

    fn do_sapazana(pid: u32) -> Option<bool> {
        descende_de(pid, std::process::id())
    }

    fn validar(webview: &Webview) -> Result<(), String> {
        if crate::diagnostico_midia::contexto_valido(webview) {
            Ok(())
        } else {
            Err("origem-invalida".into())
        }
    }

    /// A interface recebe só a posição na lista, o nome e a recusa. Nunca ids.
    #[tauri::command]
    pub async fn audio_live_listar(webview: Webview) -> Result<Value, String> {
        validar(&webview)?;
        let dump = Ambiente::default().dump().map_err(str::to_owned)?;
        let lista = candidatos(&dump, do_sapazana);
        let estado = webview.state::<Estado>();
        *travar(&estado.opcoes) = lista.iter().map(|c| c.identidade.clone()).collect();
        Ok(json!(lista
            .iter()
            .enumerate()
            .map(|(i, c)| json!({ "opcao": i, "nome": c.identidade.nome, "recusa": c.recusa }))
            .collect::<Vec<_>>()))
    }

    #[tauri::command]
    pub async fn audio_live_iniciar(webview: Webview, opcao: usize) -> Result<(), String> {
        validar(&webview)?;
        let estado = webview.state::<Estado>();
        let alvo = travar(&estado.opcoes).get(opcao).cloned().ok_or("opcao-invalida")?;
        let mut atual = travar(&estado.medicao);
        if let Some(antiga) = atual.take() {
            antiga.parar();
        }
        *atual = Some(Medicao::iniciar(&Ambiente::default(), &alvo, do_sapazana).map_err(str::to_owned)?);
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

// ── Testes ──────────────────────────────────────────────────────────────────

#[cfg(test)]
mod testes {
    use super::*;
    use serde_json::json;

    fn no(id: u64, serial: u64, pid: Option<u64>, nome: &str, classe: &str) -> Value {
        let mut p = json!({ "object.serial": serial, "media.class": classe, "application.name": nome, "application.process.binary": "jogo" });
        if let Some(pid) = pid {
            p["application.process.id"] = json!(pid);
        }
        json!({ "id": id, "type": NO, "info": { "props": p } })
    }

    fn porta(id: u64, no: u64, dir: &str, canal: &str) -> Value {
        json!({ "id": id, "type": PORTA, "info": { "props": { "node.id": no, "port.direction": dir, "audio.channel": canal } } })
    }

    fn ligacao(de: u64, para: u64) -> Value {
        json!({ "id": 900 + de * 10 + para, "type": LIGACAO, "info": { "output-node-id": de, "input-node-id": para } })
    }

    fn captura(id: u64, pid: u64) -> Value {
        json!({ "id": id, "type": NO, "info": { "props": { "node.name": NOME_CAPTURA, "application.process.id": pid, "media.class": "Stream/Input/Audio" } } })
    }

    fn ninguem(_: u32) -> Option<bool> {
        Some(false)
    }

    #[test]
    fn lista_so_fluxos_de_reproducao_de_aplicativos() {
        let dump = json!([
            no(40, 400, Some(10), "Jogo", "Stream/Output/Audio"),
            porta(41, 40, "out", "FL"),
            porta(42, 40, "out", "FR"),
            no(50, 500, Some(11), "Microfone", "Audio/Source"),
            no(51, 501, Some(12), "Fones", "Audio/Sink"),
            no(52, 502, Some(13), "Gravador", "Stream/Input/Audio"),
        ]);
        let lista = candidatos(&dump, ninguem);
        assert_eq!(lista.len(), 1);
        assert_eq!(lista[0].identidade, Identidade { serial: 400, pid: Some(10), nome: "Jogo".into() });
        assert_eq!(lista[0].recusa, None);
        assert_eq!(lista[0].portas, vec![(41, "FL".into()), (42, "FR".into())]);
    }

    #[test]
    fn exclui_o_sapazana_e_recusa_o_duvidoso() {
        let mut misturador = no(70, 700, Some(30), "Loopback", "Stream/Output/Audio");
        misturador["info"]["props"]["node.link-group"] = json!("loopback-1");
        let dump = json!([
            no(60, 600, Some(20), "WebKitWebProcess", "Stream/Output/Audio"),
            no(61, 601, None, "Sem processo", "Stream/Output/Audio"),
            no(62, 602, Some(21), "Escondido", "Stream/Output/Audio"),
            no(63, 603, Some(22), "Sem portas", "Stream/Output/Audio"),
            misturador,
            porta(64, 61, "out", "FL"),
            porta(65, 62, "out", "FL"),
            porta(66, 70, "out", "FL"),
        ]);
        let lista = candidatos(&dump, |pid| match pid {
            20 => Some(true),
            21 => None,
            _ => Some(false),
        });
        let resumo: Vec<_> = lista.iter().map(|c| (c.identidade.nome.as_str(), c.recusa)).collect();
        assert_eq!(
            resumo,
            vec![
                ("Sem processo", Some("processo-desconhecido")),
                ("Escondido", Some("processo-desconhecido")),
                ("Sem portas", Some("sem-portas")),
                ("Loopback", Some("mistura-do-sistema")),
            ]
        );
    }

    #[test]
    fn fluxo_nativo_usa_o_pid_verificado_do_cliente() {
        let mut n = no(40, 400, None, "Jogo", "Stream/Output/Audio");
        n["info"]["props"]["client.id"] = json!(30);
        let cliente = json!({ "id": 30, "type": CLIENTE, "info": { "props": { "pipewire.sec.pid": 77, "application.process.id": 5 } } });
        let lista = candidatos(&json!([n, cliente, porta(41, 40, "out", "MONO")]), ninguem);
        assert_eq!(lista[0].identidade.pid, Some(77));
        assert_eq!(lista[0].recusa, None);
    }

    #[test]
    fn nome_vem_sem_controle_e_curto() {
        let dump = json!([no(1, 2, Some(3), &format!("a\u{7}b{}", "x".repeat(100)), "Stream/Output/Audio")]);
        let nome = &candidatos(&dump, ninguem)[0].identidade.nome;
        assert!(nome.starts_with("abx") && nome.chars().count() == 48);
    }

    #[test]
    fn pares_de_canais() {
        let cap = vec![(1, "FL".to_owned()), (2, "FR".to_owned())];
        assert_eq!(pares(&[(9, "MONO".into())], &cap), Some(vec![(9, 1), (9, 2)]));
        assert_eq!(pares(&[(8, "FR".into()), (7, "FL".into()), (6, "LFE".into())], &cap), Some(vec![(7, 1), (8, 2)]));
        assert_eq!(pares(&[(8, "FR".into()), (6, "LFE".into())], &cap), None);
    }

    fn alvo() -> Identidade {
        Identidade { serial: 400, pid: Some(10), nome: "Jogo".into() }
    }

    #[test]
    fn conferencia_aceita_so_a_fonte_escolhida() {
        let base = || vec![no(40, 400, Some(10), "Jogo", "Stream/Output/Audio"), captura(80, 99), ligacao(40, 80)];
        assert_eq!(conferir(&json!(base()), &alvo(), 99), Ok(()));

        // Fonte fechou.
        assert_eq!(conferir(&json!([captura(80, 99)]), &alvo(), 99), Err("fonte-sumiu"));
        // Id reaproveitado por outro fluxo: o serial denuncia.
        let reuso = json!([no(40, 401, Some(10), "Jogo", "Stream/Output/Audio"), captura(80, 99), ligacao(40, 80)]);
        assert_eq!(conferir(&reuso, &alvo(), 99), Err("fonte-sumiu"));
        // Mesmo serial com outro dono.
        let outro = json!([no(40, 400, Some(11), "Jogo", "Stream/Output/Audio"), captura(80, 99), ligacao(40, 80)]);
        assert_eq!(conferir(&outro, &alvo(), 99), Err("fonte-mudou"));
        // Outra coisa ligada na captura (por exemplo, a voz).
        let mut mistura = base();
        mistura.extend([no(41, 410, Some(12), "Voz", "Stream/Output/Audio"), ligacao(41, 80)]);
        assert_eq!(conferir(&json!(mistura), &alvo(), 99), Err("ligacao-estranha"));
        // Ligação desfeita por fora.
        let solta = json!([no(40, 400, Some(10), "Jogo", "Stream/Output/Audio"), captura(80, 99)]);
        assert_eq!(conferir(&solta, &alvo(), 99), Err("sem-ligacao"));
        // Captura de outro processo não conta.
        assert_eq!(conferir(&json!(base()), &alvo(), 98), Err("captura-sumiu"));
    }

    #[test]
    fn nivel_e_tons() {
        assert_eq!(nivel(&[]), (0.0, 0.0));
        let (rms, pico) = nivel(&[0.5, -0.5, 0.5, -0.5]);
        assert!((rms - 0.5).abs() < 1e-6 && (pico - 0.5).abs() < 1e-6);
        let seno: Vec<f32> = (0..4800).map(|n| 0.3 * (2.0 * std::f32::consts::PI * 440.0 * n as f32 / 48_000.0).sin()).collect();
        assert!((amplitude(&seno, 440.0) - 0.3).abs() < 0.01);
        assert!(amplitude(&seno, 880.0) < 0.01);
    }

    #[test]
    fn descendencia_de_processos() {
        let eu = std::process::id();
        assert_eq!(descende_de(eu, eu), Some(true));
        assert_eq!(descende_de(eu, 1), Some(true));
        assert_eq!(descende_de(1, eu), Some(false));
        assert_eq!(descende_de(u32::MAX - 1, eu), None);
    }

    #[cfg(target_os = "linux")]
    mod isolado;
}
