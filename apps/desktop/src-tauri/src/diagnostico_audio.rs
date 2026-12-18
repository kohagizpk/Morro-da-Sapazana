//! 1.1e.2 · Medidor do áudio candidato da Live (Linux, só desenvolvimento).
//!
//! Usa as ferramentas que acompanham o PipeWire (`pw-dump`, `pw-cat`,
//! `pw-link`), chamadas sem shell e com argumentos numéricos. A captura nasce
//! sem ligação automática e recebe somente as portas do fluxo escolhido, por
//! isso nunca cai na mistura dos fones. O áudio fica neste processo: só o
//! nível agregado (RMS e pico) sai daqui. Nada é gravado ou registrado.

use crate::diagnostico_midia::{quadro, Envio};
use serde_json::Value;
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read};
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
        Self::ler_dump(self.iniciar_dump()?)
    }

    /// O pid do `pw-dump` serve de marcador para o portão (1.1e.4a).
    fn iniciar_dump(&self) -> Result<Child, &'static str> {
        self.comando("pw-dump").stdout(Stdio::piped()).spawn().map_err(|_| "sem-pipewire")
    }

    fn ler_dump(filho: Child) -> Result<Value, &'static str> {
        let saida = filho.wait_with_output().map_err(|_| "sem-pipewire")?;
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
/// Devolve os ids da fonte e da captura, para o monitor do grafo.
pub fn conferir(dump: &Value, alvo: &Identidade, pid_captura: u32) -> Result<(u64, u64), &'static str> {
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
    Ok((id_fonte.ok_or("fonte-sumiu")?, id_captura.ok_or("captura-sumiu")?))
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

// ── Portão da ponte (1.1e.4a, corrigido na 15A) ─────────────────────────────

/// Blocos de 20 ms para a trilha da Live.
const BLOCO_QUADROS: usize = TAXA / 50;
/// Conferência completa do grafo enquanto envia (só medindo, 500 ms).
const CONFERENCIA_ENVIO: Duration = Duration::from_millis(100);
/// 2 s sem cobertura: a vigia atrasou demais e o envio para.
const MAX_PENDENTES: usize = 100;

/// Cada conferência completa é também um marcador: o `pw-dump` dela entra no
/// PipeWire como um cliente novo, que o monitor vê na ordem dos eventos.
struct Marcador {
    pid: u32,
    inicio: Instant,
    conferido: bool,
    visto: bool,
}

/// Segura os blocos até uma barreira ordenada os cobrir: uma conferência
/// começada depois do bloco passou, e o monitor já leu o cliente dela. Como o
/// PipeWire entrega os eventos em ordem, ler o marcador prova que toda
/// ligação criada antes dele, mesmo desfeita depois, já foi examinada.
/// Nenhuma espera por tempo. Fechado, descarta tudo e não abre mais.
#[derive(Default)]
pub struct Portao {
    pendentes: VecDeque<(Instant, Vec<u8>)>,
    marcadores: VecDeque<Marcador>,
    coberto_ate: Option<Instant>,
    fechado: bool,
}

impl Portao {
    /// Devolve `false` quando a fila encheu sem cobertura.
    pub fn chegou(&mut self, quando: Instant, bloco: Vec<u8>) -> bool {
        if self.fechado {
            return true;
        }
        if self.pendentes.len() >= MAX_PENDENTES {
            return false;
        }
        self.pendentes.push_back((quando, bloco));
        true
    }

    /// Uma conferência vai começar; `inicio` é anterior ao processo dela.
    pub fn marcar(&mut self, pid: u32, inicio: Instant) {
        self.marcadores.push_back(Marcador { pid, inicio, conferido: false, visto: false });
    }

    /// O retrato daquela conferência estava limpo.
    pub fn conferido(&mut self, pid: u32) {
        if let Some(m) = self.marcadores.iter_mut().find(|m| m.pid == pid) {
            m.conferido = true;
        }
        self.avancar();
    }

    /// O monitor leu o cliente `pid`: tudo que veio antes dele também.
    pub fn visto(&mut self, pid: u32) {
        if let Some(i) = self.marcadores.iter().position(|m| m.pid == pid) {
            self.marcadores.iter_mut().take(i + 1).for_each(|m| m.visto = true);
        }
        self.avancar();
    }

    fn avancar(&mut self) {
        if let Some(c) = self.marcadores.iter().rev().find(|m| m.visto && m.conferido).map(|m| m.inicio) {
            self.coberto_ate = self.coberto_ate.max(Some(c));
            self.marcadores.retain(|m| m.inicio > c);
        }
    }

    pub fn fechar(&mut self) {
        self.fechado = true;
        self.pendentes.clear();
        self.marcadores.clear();
    }

    /// Um bloco coberto por vez: quem envia solta a trava antes de enviar.
    pub fn proximo(&mut self) -> Option<Vec<u8>> {
        let &(quando, _) = self.pendentes.front()?;
        if self.fechado || self.coberto_ate.is_none_or(|c| quando >= c) {
            return None;
        }
        self.pendentes.pop_front().map(|(_, b)| b)
    }
}

/// Entrega os blocos cobertos, um a um, sem segurar o portão durante o envio.
/// Devolve `false` se o destino fechou.
fn entregar(portao: &Mutex<Portao>, enviar: &mut Envio) -> bool {
    loop {
        let proximo = travar(portao).proximo();
        let Some(bloco) = proximo else { return true };
        if !enviar(bloco) {
            return false;
        }
    }
}

/// Lê o `pw-cli --monitor`, que imprime cada objeto criado ou removido com as
/// propriedades do próprio aviso do PipeWire, na ordem, mesmo que o objeto já
/// tenha sumido. (O `pw-dump --monitor` e o `pw-mon` perdem ligações
/// transitórias quando atrasam.)
#[derive(Default)]
pub struct Vigia {
    alvo: Option<(u64, u64)>,
    /// Ligações vistas antes de a fonte e a captura serem conhecidas.
    anteriores: Vec<(Option<u64>, Option<u64>)>,
    evento: Option<Evento>,
}

struct Evento {
    criado: bool,
    id: u64,
    tipo: String,
    saida: Option<u64>,
    entrada: Option<u64>,
}

fn aspas(v: &str) -> &str {
    v.trim().trim_matches('"')
}

impl Vigia {
    /// Uma linha do monitor. Devolve o pid de um cliente criado (marcador) ou
    /// o motivo para parar. Uma ligação é julgada quando o evento seguinte
    /// começa, com todas as propriedades lidas.
    pub fn linha(&mut self, linha: &str) -> Result<Option<u32>, &'static str> {
        let cabecalho = ["added global:", "removed global:"].iter().find_map(|m| linha.split_once(m).map(|(_, r)| (*m, r)));
        if let Some((marca, resto)) = cabecalho {
            self.fechar_evento()?;
            let resto = resto.trim();
            let id = resto.strip_prefix("id ").and_then(|r| r.split(',').next()).and_then(|n| n.trim().parse().ok());
            let tipo = resto.split_once("type ").map(|(_, t)| t.split('/').next().unwrap_or("").to_owned());
            let (Some(id), Some(tipo)) = (id, tipo) else { return Err("monitor-invalido") };
            self.evento = Some(Evento { criado: marca == "added global:", id, tipo, saida: None, entrada: None });
            return Ok(None);
        }
        if let (Some(ev), Some((chave, valor))) = (self.evento.as_mut(), linha.trim().split_once(" = ")) {
            match chave {
                "link.output.node" => ev.saida = aspas(valor).parse().ok(),
                "link.input.node" => ev.entrada = aspas(valor).parse().ok(),
                // Os eventos anteriores já foram examinados quando o
                // cabeçalho deste cliente chegou: o marcador vale agora.
                "pipewire.sec.pid" if ev.criado && ev.tipo == CLIENTE => return Ok(aspas(valor).parse().ok()),
                _ => {}
            }
        }
        Ok(None)
    }

    fn fechar_evento(&mut self) -> Result<(), &'static str> {
        let Some(ev) = self.evento.take() else { return Ok(()) };
        if ev.tipo == LIGACAO && ev.criado {
            match self.alvo {
                Some(alvo) => ligacao_segura(ev.saida, ev.entrada, alvo)?,
                None => self.anteriores.push((ev.saida, ev.entrada)),
            }
        }
        if let (false, Some((fonte, captura))) = (ev.criado, self.alvo) {
            if ev.id == fonte {
                return Err("fonte-sumiu");
            }
            if ev.id == captura {
                return Err("captura-sumiu");
            }
        }
        Ok(())
    }

    /// Fonte e captura conhecidas: confere também o que veio antes.
    pub fn alvo(&mut self, fonte: u64, captura: u64) -> Result<(), &'static str> {
        self.alvo = Some((fonte, captura));
        std::mem::take(&mut self.anteriores).into_iter().try_for_each(|(s, e)| ligacao_segura(s, e, (fonte, captura)))
    }
}

/// Uma ligação nova só pode entrar na captura vindo da fonte. Sem saber o
/// destino, recusa.
fn ligacao_segura(saida: Option<u64>, entrada: Option<u64>, (fonte, captura): (u64, u64)) -> Result<(), &'static str> {
    match entrada {
        None => Err("ligacao-estranha"),
        Some(e) if e == captura && saida != Some(fonte) => Err("ligacao-estranha"),
        _ => Ok(()),
    }
}

// ── Medição e envio ─────────────────────────────────────────────────────────

struct Partes {
    filho: Mutex<Child>,
    monitor: Mutex<Option<Child>>,
    leitura: Mutex<Leitura>,
    portao: Mutex<Portao>,
    vigia: Mutex<Vigia>,
}

pub struct Medicao(Arc<Partes>);

fn travar<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn encerrar(p: &Partes, motivo: Option<&'static str>) {
    let mut l = travar(&p.leitura);
    if l.ativa {
        l.ativa = false;
        l.motivo = motivo;
        l.rms = 0.0;
        l.pico = 0.0;
    }
    drop(l);
    travar(&p.portao).fechar();
    let matar = |f: &mut Child| {
        let _ = f.kill();
        let _ = f.wait();
    };
    matar(&mut travar(&p.filho));
    if let Some(m) = travar(&p.monitor).as_mut() {
        matar(m);
    }
}

impl Medicao {
    /// `do_sapazana` repete a checagem da lista no momento de ligar. Com
    /// `envio`, os blocos de áudio passam pelo portão e seguem para a ponte.
    pub fn iniciar(
        amb: &Ambiente,
        alvo: &Identidade,
        do_sapazana: impl Fn(u32) -> Option<bool>,
        envio: Option<Envio>,
    ) -> Result<Self, &'static str> {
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

        // Ao enviar, o monitor liga antes de a captura existir: toda ligação
        // feita nela aparece entre os eventos dele.
        let mut monitor = None;
        if envio.is_some() {
            let mut filho = amb.comando("pw-cli").arg("--monitor").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().map_err(|_| "sem-pipewire")?;
            let mut leitor = BufReader::new(filho.stdout.take().ok_or("sem-pipewire")?);
            let mut primeira = String::new();
            if leitor.read_line(&mut primeira).unwrap_or(0) == 0 {
                let _ = filho.kill();
                let _ = filho.wait();
                return Err("sem-pipewire");
            }
            monitor = Some((filho, leitor, primeira));
        }

        let captura = amb
            .comando("pw-cat")
            .args(["--record", "--raw", "--format", "f32", "--channels", "2", "--rate", "48000", "--target", "0"])
            .args(["-P", &format!("{{ node.name = {NOME_CAPTURA} node.autoconnect = false node.dont-reconnect = true }}")])
            .arg("-")
            .stdout(Stdio::piped())
            .spawn();
        let mut filho = match captura {
            Ok(f) => f,
            Err(_) => {
                if let Some((mut m, _, _)) = monitor {
                    let _ = m.kill();
                    let _ = m.wait();
                }
                return Err("sem-pipewire");
            }
        };
        let pid = filho.id();
        let saida = filho.stdout.take();
        let medicao = Medicao(Arc::new(Partes {
            filho: Mutex::new(filho),
            monitor: Mutex::new(None),
            leitura: Mutex::new(Leitura { ativa: true, ..Leitura::default() }),
            portao: Mutex::new(Portao::default()),
            vigia: Mutex::new(Vigia::default()),
        }));
        let enviando = monitor.is_some();
        if let Some((filho, leitor, primeira)) = monitor {
            *travar(&medicao.0.monitor) = Some(filho);
            let p = medicao.0.clone();
            thread::spawn(move || vigiar(leitor, primeira, &p));
        }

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
        let (fonte, captura) = conferir(&amb.dump()?, alvo, pid)?;
        travar(&medicao.0.vigia).alvo(fonte, captura)?;
        if !travar(&medicao.0.leitura).ativa {
            return Err(travar(&medicao.0.leitura).motivo.unwrap_or("monitor-sumiu"));
        }

        if let Some(saida) = saida {
            let p = medicao.0.clone();
            thread::spawn(move || ler(saida, &p, envio));
        }
        let (p, amb, alvo) = (medicao.0.clone(), amb.clone(), alvo.clone());
        let intervalo = if enviando { CONFERENCIA_ENVIO } else { INTERVALO_CONFERENCIA };
        thread::spawn(move || loop {
            thread::sleep(intervalo);
            if !travar(&p.leitura).ativa {
                break;
            }
            let resultado = if enviando {
                let inicio = Instant::now();
                amb.iniciar_dump().and_then(|filho| {
                    let marca = filho.id();
                    travar(&p.portao).marcar(marca, inicio);
                    Ambiente::ler_dump(filho).and_then(|d| conferir(&d, &alvo, pid)).map(|_| marca)
                })
            } else {
                amb.dump().and_then(|d| conferir(&d, &alvo, pid)).map(|_| 0)
            };
            match resultado {
                Ok(marca) => travar(&p.portao).conferido(marca),
                Err(motivo) => {
                    encerrar(&p, Some(motivo));
                    break;
                }
            }
        });
        Ok(medicao)
    }

    #[cfg_attr(not(any(dev, test)), allow(dead_code))]
    pub fn leitura(&self) -> Leitura {
        *travar(&self.0.leitura)
    }

    pub fn parar(&self) {
        encerrar(&self.0, None);
    }
}

impl Drop for Medicao {
    fn drop(&mut self) {
        self.parar();
    }
}

fn vigiar(mut leitor: BufReader<ChildStdout>, primeira: String, p: &Partes) {
    let mut linha = primeira;
    loop {
        let resultado = travar(&p.vigia).linha(&linha);
        match resultado {
            Ok(Some(marca)) => travar(&p.portao).visto(marca),
            Ok(None) => {}
            Err(motivo) => {
                encerrar(p, Some(motivo));
                return;
            }
        }
        linha.clear();
        if leitor.read_line(&mut linha).unwrap_or(0) == 0 {
            encerrar(p, Some("monitor-sumiu"));
            return;
        }
    }
}

fn ler(mut saida: ChildStdout, p: &Partes, mut envio: Option<Envio>) {
    let mut bytes = vec![0u8; BLOCO_QUADROS * 2 * 4];
    let mut janela: Vec<f32> = Vec::with_capacity(JANELA_QUADROS * 2);
    let mut seq = 0u64;
    while saida.read_exact(&mut bytes).is_ok() {
        if let Some(enviar) = envio.as_mut() {
            seq += 1;
            if !travar(&p.portao).chegou(Instant::now(), quadro(seq, &bytes)) {
                encerrar(p, Some("monitor-atrasado"));
                return;
            }
            if !entregar(&p.portao, enviar) {
                encerrar(p, Some("ponte-fechou"));
                return;
            }
        }
        janela.extend(bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])));
        if janela.len() < JANELA_QUADROS * 2 {
            continue;
        }
        let (rms, pico) = nivel(&janela);
        let mut l = travar(&p.leitura);
        if !l.ativa {
            return;
        }
        (l.rms, l.pico) = (rms, pico);
        #[cfg(test)]
        {
            let esquerdo: Vec<f32> = janela.iter().step_by(2).copied().collect();
            l.tons = [amplitude(&esquerdo, 440.0), amplitude(&esquerdo, 880.0)];
        }
        drop(l);
        janela.clear();
    }
    encerrar(p, Some("captura-sumiu"));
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

#[cfg(target_os = "linux")]
pub mod comandos {
    use super::*;
    use serde_json::json;
    use tauri::ipc::{Channel, InvokeResponseBody};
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
        // Em desenvolvimento, a origem do Vite conferida pelo diagnóstico; no
        // app empacotado (2.5b), a janela principal com a interface do app.
        #[cfg(dev)]
        let valida = crate::diagnostico_midia::contexto_valido(webview);
        #[cfg(not(dev))]
        let valida = crate::janela_do_app(webview);
        if valida {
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

    fn ligar(webview: &Webview, opcao: usize, envio: Option<Envio>) -> Result<(), String> {
        validar(webview)?;
        let estado = webview.state::<Estado>();
        let alvo = travar(&estado.opcoes).get(opcao).cloned().ok_or("opcao-invalida")?;
        let mut atual = travar(&estado.medicao);
        if let Some(antiga) = atual.take() {
            antiga.parar();
        }
        *atual = Some(Medicao::iniciar(&Ambiente::default(), &alvo, do_sapazana, envio).map_err(str::to_owned)?);
        Ok(())
    }

    #[tauri::command]
    #[cfg_attr(not(dev), allow(dead_code))]
    pub async fn audio_live_iniciar(webview: Webview, opcao: usize) -> Result<(), String> {
        ligar(&webview, opcao, None)
    }

    /// 1.1e.4a · Mede e entrega os blocos aprovados pelo portão à WebView.
    #[tauri::command]
    pub async fn audio_live_transmitir(webview: Webview, opcao: usize, canal: Channel) -> Result<(), String> {
        ligar(&webview, opcao, Some(Box::new(move |b| canal.send(InvokeResponseBody::Raw(b)).is_ok())))
    }

    #[tauri::command]
    #[cfg_attr(not(dev), allow(dead_code))]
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
        assert_eq!(conferir(&json!(base()), &alvo(), 99), Ok((40, 80)));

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

    // ── Portão e vigia (pendência 17d) ──

    fn ligacao_vista(id: u64, de: u64, para: u64) -> Vec<String> {
        vec![
            format!("remote 0 added global: \tid {id}, type PipeWire:Interface:Link/3"),
            "\tproperties:".into(),
            format!("\t\tlink.output.node = \"{de}\""),
            format!("\t\tlink.input.node = \"{para}\""),
        ]
    }

    fn removido(id: u64, tipo: &str) -> Vec<String> {
        vec![format!("remote 0 removed global: \tid {id}, type PipeWire:Interface:{tipo}/3")]
    }

    fn cliente(id: u64, pid: u32) -> Vec<String> {
        vec![format!("remote 0 added global: \tid {id}, type PipeWire:Interface:Client/3"), format!("\t\tpipewire.sec.pid = \"{pid}\"")]
    }

    /// Passa as linhas pela vigia e aplica marcadores e erros no portão.
    fn monitor_le(v: &mut Vigia, p: &mut Portao, linhas: &[String]) -> Result<(), &'static str> {
        for l in linhas {
            match v.linha(l) {
                Ok(Some(pid)) => p.visto(pid),
                Ok(None) => {}
                Err(e) => {
                    p.fechar();
                    return Err(e);
                }
            }
        }
        Ok(())
    }

    fn em(t0: Instant) -> impl Fn(u64) -> Instant {
        move |n| t0 + Duration::from_millis(n)
    }

    /// Cenário da Chefe: monitor em 0 ms, ligação indevida de 10 a 70 ms,
    /// bloco em 40 ms, retrato limpo em 100 ms, liberação em 200 ms e os
    /// eventos só chegam ao monitor em 250 ms. O portão antigo liberava o bloco.
    #[test]
    fn monitor_atrasado_nao_libera_bloco_da_ligacao_transitoria() {
        let ms = em(Instant::now());
        let (mut v, mut p) = (Vigia::default(), Portao::default());
        v.alvo(40, 80).unwrap();
        p.chegou(ms(40), vec![40]);
        p.marcar(500, ms(100));
        p.conferido(500); // o retrato não vê a ligação, já desfeita
        assert_eq!(p.proximo(), None, "200 ms: sem o marcador lido, nada sai");
        let atrasados: Vec<String> = [ligacao_vista(90, 55, 80), removido(90, "Link"), cliente(91, 500)].concat();
        assert_eq!(monitor_le(&mut v, &mut p, &atrasados), Err("ligacao-estranha"));
        assert_eq!(p.proximo(), None);
        assert!(p.chegou(ms(300), vec![1]));
        p.marcar(501, ms(400));
        p.conferido(501);
        p.visto(501);
        assert_eq!(p.proximo(), None, "fechado não abre mais");
    }

    #[test]
    fn grafo_estavel_libera_em_ordem_pelos_marcadores() {
        let ms = em(Instant::now());
        let (mut v, mut p) = (Vigia::default(), Portao::default());
        v.alvo(40, 80).unwrap();
        monitor_le(&mut v, &mut p, &ligacao_vista(90, 40, 80)).unwrap(); // a ligação legítima
        p.chegou(ms(10), vec![10]);
        p.chegou(ms(30), vec![30]);
        p.marcar(500, ms(20));
        monitor_le(&mut v, &mut p, &cliente(91, 500)).unwrap();
        assert_eq!(p.proximo(), None, "visto, mas o retrato ainda não voltou");
        p.conferido(500);
        assert_eq!(p.proximo(), Some(vec![10]));
        assert_eq!(p.proximo(), None, "o bloco de 30 ms chegou depois do marcador");
        p.chegou(ms(130), vec![130]);
        p.marcar(501, ms(120));
        p.conferido(501);
        monitor_le(&mut v, &mut p, &[removido(91, "Client"), cliente(91, 501), removido(91, "Client")].concat()).unwrap();
        assert_eq!(p.proximo(), Some(vec![30]));
        assert_eq!(p.proximo(), None);
        p.visto(999); // cliente de outro programa não cobre nada
        assert_eq!(p.proximo(), None);
    }

    #[test]
    fn monitor_congelado_nao_libera_e_enche_a_fila() {
        let ms = em(Instant::now());
        let mut p = Portao::default();
        for i in 0..MAX_PENDENTES as u64 {
            assert!(p.chegou(ms(i * 20), vec![1]));
            p.marcar(1000 + i as u32, ms(i * 20 + 10));
            p.conferido(1000 + i as u32);
        }
        assert_eq!(p.proximo(), None, "retratos limpos sem o monitor não bastam");
        assert!(!p.chegou(ms(5000), vec![1]), "fila cheia: o envio deve parar");
    }

    #[test]
    fn vigia_recusa_eventos_invalidos_e_sumicos() {
        let mut v = Vigia::default();
        v.alvo(40, 80).unwrap();
        assert_eq!(v.linha("lixo sem formato"), Ok(None));
        assert_eq!(v.linha("remote 0 added global: \tid x, type PipeWire:Interface:Link/3"), Err("monitor-invalido"));
        let mut v = Vigia::default();
        v.alvo(40, 80).unwrap();
        v.linha("remote 0 added global: \tid 9, type PipeWire:Interface:Link/3").unwrap();
        v.linha("\t\tlink.output.node = \"55\"").unwrap();
        assert_eq!(v.linha(&removido(9, "Link")[0]), Err("ligacao-estranha"), "sem destino conhecido, recusa");
        let mut v = Vigia::default();
        v.alvo(40, 80).unwrap();
        v.linha(&removido(40, "Node")[0]).unwrap();
        assert_eq!(v.linha(&cliente(1, 2)[0]), Err("fonte-sumiu"));
        let mut v = Vigia::default();
        v.alvo(40, 80).unwrap();
        v.linha(&removido(80, "Node")[0]).unwrap();
        assert_eq!(v.linha(&cliente(1, 2)[0]), Err("captura-sumiu"));
        let mut v = Vigia::default();
        for l in [ligacao_vista(9, 40, 80), ligacao_vista(10, 55, 70), cliente(11, 7)].concat() {
            v.linha(&l).unwrap();
        }
        assert_eq!(v.alvo(40, 80), Ok(()), "ligações de outros programas não importam");
        let mut v = Vigia::default();
        for l in [ligacao_vista(9, 55, 80), cliente(11, 7)].concat() {
            v.linha(&l).unwrap();
        }
        assert_eq!(v.alvo(40, 80), Err("ligacao-estranha"), "a ligação anterior aos ids também conta");
    }

    #[test]
    fn nova_autorizacao_comeca_um_portao_novo() {
        let ms = em(Instant::now());
        let mut velho = Portao::default();
        velho.fechar();
        assert!(velho.chegou(ms(1), vec![1]));
        assert_eq!(velho.proximo(), None);
        let mut novo = Portao::default();
        novo.chegou(ms(1), vec![1]);
        novo.marcar(7, ms(2));
        novo.conferido(7);
        novo.visto(7);
        assert_eq!(novo.proximo(), Some(vec![1]));
    }

    #[test]
    fn encerrar_durante_a_entrega_para_no_bloco_seguinte() {
        let ms = em(Instant::now());
        let portao = Arc::new(Mutex::new(Portao::default()));
        {
            let mut p = travar(&portao);
            for i in 0..5 {
                p.chegou(ms(i), vec![i as u8]);
            }
            p.marcar(7, ms(10));
            p.conferido(7);
            p.visto(7);
        }
        let enviados = Arc::new(Mutex::new(Vec::new()));
        let (pt, env) = (portao.clone(), enviados.clone());
        let mut enviar: Envio = Box::new(move |b| {
            // O envio roda sem a trava: a parada consegue fechar o portão agora.
            pt.try_lock().expect("portão travado durante o envio").fechar();
            env.lock().unwrap().push(b);
            true
        });
        assert!(entregar(&portao, &mut enviar));
        assert_eq!(*enviados.lock().unwrap(), vec![vec![0]]);
    }

    #[cfg(target_os = "linux")]
    mod isolado;
}
