//! 1.1e.4b · Dois clientes independentes em redes virtuais no mesmo PC.
//!
//! Cada cliente tem o próprio PipeWire privado (com pipewire-pulse, para o
//! Chromium tocar a voz recebida nos fones virtuais), um "jogo" sintético, um
//! Chromium sem tela num namespace de rede próprio e a `Medicao` com o portão
//! da 15A. Os namespaces nascem sem sudo (namespace de usuário), ligam-se só
//! entre si por um par veth e não têm rota para fora. Sem STUN, TURN ou
//! servidor de sinalização: o teste copia a oferta e a resposta de um cliente
//! para o outro. A página recebe os blocos do Rust pelo protocolo de
//! depuração do Chromium (pipe), no lugar do canal do Tauri.
//!
//! Lento e dependente do Chromium, por isso fica de fora do `cargo test`:
//!   cargo test rede -- --ignored --nocapture --test-threads=1

use super::*;
use serde_json::json;
use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::BufRead;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicU64;
use std::sync::mpsc;

const TOM_PRESENTE: f64 = 0.15;
const TOM_AUSENTE: f64 = 0.003;
const SILENCIO: f64 = 0.001;

// ── Rede: dois namespaces ligados só entre si ───────────────────────────────

fn no_ns(pid: u32) -> Command {
    let mut c = Command::new("nsenter");
    c.args(["-t", &pid.to_string(), "-U", "--preserve-credentials", "-n", "--"]);
    c.stdin(Stdio::null());
    c
}

fn rodar_ns(pid: u32, script: &str) -> String {
    let saida = no_ns(pid).args(["sh", "-c", script]).output().unwrap();
    assert!(saida.status.success(), "{script}: {}", String::from_utf8_lossy(&saida.stderr));
    String::from_utf8_lossy(&saida.stdout).into_owned()
}

fn esperar_ns(pid: u32) {
    let meu = std::fs::read_link("/proc/self/ns/net").unwrap();
    esperar(|| std::fs::read_link(format!("/proc/{pid}/ns/net")).is_ok_and(|n| n != meu));
}

struct Rede {
    a: Child,
    b: Child,
}

impl Rede {
    fn criar() -> Rede {
        let silencio = || (Stdio::null(), Stdio::null(), Stdio::null());
        let (i, o, e) = silencio();
        let a = Command::new("unshare")
            .args(["--user", "--map-root-user", "--net", "--", "sleep", "infinity"])
            .stdin(i)
            .stdout(o)
            .stderr(e)
            .spawn()
            .unwrap();
        esperar_ns(a.id());
        let (i, o, e) = silencio();
        let b = Command::new("nsenter")
            .args(["-t", &a.id().to_string(), "-U", "--preserve-credentials", "--", "unshare", "--net", "--", "sleep", "infinity"])
            .stdin(i)
            .stdout(o)
            .stderr(e)
            .spawn()
            .unwrap();
        esperar_ns(b.id());
        let rede = Rede { a, b };
        rodar_ns(
            rede.a(),
            &format!(
                "ip link set lo up && ip link add va type veth peer name vb netns {} && ip addr add 10.77.0.1/24 dev va && ip link set va up && ip route add default via 10.77.0.2",
                rede.b()
            ),
        );
        rodar_ns(rede.b(), "ip link set lo up && ip addr add 10.77.0.2/24 dev vb && ip link set vb up && ip route add default via 10.77.0.1");
        // O Chromium só reúne candidatos com uma rota padrão. Cada lado aponta
        // para o outro, e nenhum repassa pacotes: nada sai do par.
        for ns in [rede.a(), rede.b()] {
            assert_eq!(rodar_ns(ns, "cat /proc/sys/net/ipv4/ip_forward /proc/sys/net/ipv6/conf/all/forwarding"), "0\n0\n");
        }
        rede
    }

    fn a(&self) -> u32 {
        self.a.id()
    }

    fn b(&self) -> u32 {
        self.b.id()
    }
}

impl Drop for Rede {
    fn drop(&mut self) {
        for f in [&mut self.a, &mut self.b] {
            let _ = f.kill();
            let _ = f.wait();
        }
    }
}

// ── Protocolo de depuração do Chromium por pipe ─────────────────────────────

type Esperas = Arc<Mutex<HashMap<u64, mpsc::Sender<Value>>>>;

struct Cdp {
    escrita: Mutex<File>,
    id: AtomicU64,
    esperas: Esperas,
    sessao: Mutex<Option<String>>,
}

impl Cdp {
    fn abrir(escrita: File, leitura: File) -> Arc<Cdp> {
        let esperas: Esperas = Arc::default();
        let e = esperas.clone();
        thread::spawn(move || {
            let mut leitor = BufReader::new(leitura);
            let mut msg = Vec::new();
            while leitor.read_until(0, &mut msg).unwrap_or(0) > 0 {
                msg.pop();
                if let Ok(v) = serde_json::from_slice::<Value>(&msg) {
                    if let Some(tx) = v["id"].as_u64().and_then(|id| e.lock().unwrap().remove(&id)) {
                        let _ = tx.send(v);
                    }
                }
                msg.clear();
            }
            e.lock().unwrap().clear();
        });
        Arc::new(Cdp { escrita: Mutex::new(escrita), id: AtomicU64::new(1), esperas, sessao: Mutex::new(None) })
    }

    fn enviar(&self, metodo: &str, params: Value, resposta: Option<mpsc::Sender<Value>>) -> bool {
        let id = self.id.fetch_add(1, Ordering::Relaxed);
        let mut msg = json!({ "id": id, "method": metodo, "params": params });
        if let Some(s) = self.sessao.lock().unwrap().as_ref() {
            msg["sessionId"] = json!(s);
        }
        if let Some(tx) = resposta {
            self.esperas.lock().unwrap().insert(id, tx);
        }
        let mut bytes = serde_json::to_vec(&msg).unwrap();
        bytes.push(0);
        self.escrita.lock().unwrap().write_all(&bytes).is_ok()
    }

    fn chamar(&self, metodo: &str, params: Value) -> Value {
        let (tx, rx) = mpsc::channel();
        assert!(self.enviar(metodo, params, Some(tx)), "pipe do Chromium fechou");
        let r = rx.recv_timeout(Duration::from_secs(20)).unwrap_or_else(|_| panic!("{metodo}: sem resposta"));
        assert!(r["error"].is_null(), "{metodo}: {}", r["error"]);
        r["result"].clone()
    }

    fn avaliar(&self, expr: &str) -> Value {
        let r = self.chamar("Runtime.evaluate", json!({ "expression": expr, "awaitPromise": true, "returnByValue": true }));
        assert!(r["exceptionDetails"].is_null(), "{expr}: {}", r["exceptionDetails"]);
        r["result"]["value"].clone()
    }

    /// Sem esperar resposta: é o caminho de cada bloco da ponte.
    fn disparar(&self, expr: &str) -> bool {
        self.enviar("Runtime.evaluate", json!({ "expression": expr }), None)
    }
}

fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            s.push(if i <= c.len() { T[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    s
}

#[test]
fn base64_confere() {
    assert_eq!(base64(b""), "");
    assert_eq!(base64(b"f"), "Zg==");
    assert_eq!(base64(b"fo"), "Zm8=");
    assert_eq!(base64(b"foobar"), "Zm9vYmFy");
}

// ── Cliente: PipeWire privado, jogo, Chromium num namespace ─────────────────

struct Cliente {
    nome: &'static str,
    ns: u32,
    cdp: Arc<Cdp>,
    navegador: Child,
    servidor: Child,
    jogo: Tom,
    jogo_hz: f64,
    voz_hz: f64,
    iso: Isolado,
}

impl Drop for Cliente {
    fn drop(&mut self) {
        for f in [&mut self.navegador, &mut self.servidor] {
            let _ = f.kill();
            let _ = f.wait();
        }
    }
}

fn variaveis(amb: &Ambiente) -> Vec<(String, String)> {
    amb.0.clone().unwrap()
}

impl Cliente {
    fn abrir(nome: &'static str, ns: u32, pagina: &Path, jogo_hz: f64, voz_hz: f64) -> Cliente {
        let mut iso = montar().expect("PipeWire");
        let pulso = iso.amb.comando("pipewire-pulse").stdout(Stdio::null()).spawn().unwrap();
        iso.daemons.push(pulso);
        let soquete = iso.pasta.join("run/pulse/native");
        esperar(|| soquete.exists());

        let servidor = no_ns(ns)
            .args(["python3", "-m", "http.server", "8000", "--bind", "127.0.0.1", "--directory"])
            .arg(pagina)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();

        let base = iso.pasta.join("cdp");
        for ponta in ["in", "out"] {
            assert!(Command::new("mkfifo").arg(base.with_extension(ponta)).status().unwrap().success());
        }
        let perfil = iso.pasta.join("chromium");
        let navegador = no_ns(ns)
            .env_clear()
            .envs(variaveis(&iso.amb))
            .env("PULSE_SERVER", format!("unix:{}", soquete.display()))
            .args(["sh", "-c", r#"exec "$@" 3<"$0.in" 4>"$0.out""#])
            .arg(&base)
            .arg("chromium")
            .args([
                "--headless=new",
                "--no-sandbox",
                "--remote-debugging-pipe",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-background-networking",
                "--disable-component-update",
                "--disable-sync",
                "--disable-default-apps",
                "--disable-extensions",
                "--disable-breakpad",
                "--disable-gpu",
                "--password-store=basic",
                "--autoplay-policy=no-user-gesture-required",
                "--disable-features=WebRtcHideLocalIpsWithMdns",
                // Nenhuma consulta DNS: só a página local e o par virtual.
                "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
                "--disable-background-timer-throttling",
                "--disable-renderer-backgrounding",
            ])
            .arg(format!("--user-data-dir={}", perfil.display()))
            .arg("about:blank")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let escrita = OpenOptions::new().write(true).open(base.with_extension("in")).unwrap();
        let leitura = File::open(base.with_extension("out")).unwrap();
        let cdp = Cdp::abrir(escrita, leitura);
        let alvo = cdp.chamar("Target.createTarget", json!({ "url": "about:blank" }));
        let sessao = cdp.chamar("Target.attachToTarget", json!({ "targetId": alvo["targetId"], "flatten": true }));
        *cdp.sessao.lock().unwrap() = Some(sessao["sessionId"].as_str().unwrap().to_owned());
        esperar(|| rodar_ns(ns, "ss -Hltn").contains("127.0.0.1:8000"));
        cdp.chamar("Page.navigate", json!({ "url": "http://127.0.0.1:8000/" }));
        esperar(|| cdp.avaliar("typeof cliente") == "object");
        cdp.avaliar(&format!("cliente.iniciarVoz({voz_hz})"));

        let jogo = Tom::tocar(&iso.amb, jogo_hz as f32, &format!("Jogo {nome}"));
        let cliente = Cliente { nome, ns, cdp, navegador, servidor, jogo, jogo_hz, voz_hz, iso };
        cliente.esperar_jogo_tocando();
        cliente
    }

    fn esperar_jogo_tocando(&self) {
        esperar(|| {
            let objs = objetos(&self.iso.amb);
            no_por_pid(&objs, self.jogo.pid()).is_some_and(|n| !destinos(&objs, n["id"].as_u64().unwrap()).is_empty())
        });
    }

    fn sapazana(&self) -> impl Fn(u32) -> Option<bool> + use<> {
        let raiz = self.navegador.id();
        move |pid| descende_de(pid, raiz)
    }

    fn alvo(&self) -> Identidade {
        candidatos(&self.iso.amb.dump().unwrap(), self.sapazana())
            .into_iter()
            .find(|c| c.identidade.pid == Some(self.jogo.pid()))
            .expect("jogo na lista")
            .identidade
    }

    fn ler(&self) -> Value {
        self.cdp.avaliar("cliente.ler()")
    }

    /// Amplitudes no monitor dos fones virtuais do PipeWire privado (instrumento do teste).
    fn ouvir_fones(&self, freqs: &[f64]) -> Vec<f64> {
        let fones = no_por_nome(&objetos(&self.iso.amb), "node.name", "fones-virtuais").unwrap();
        let serial = num(&props(&fones)["object.serial"]).unwrap();
        let saida = self
            .iso
            .amb
            .comando("pw-cat")
            .args(["--record", "--raw", "--format", "f32", "--channels", "2", "--rate", "48000", "-n", "24000"])
            .args(["--target", &serial.to_string(), "-P", "{ stream.capture.sink = true }", "-"])
            .output()
            .unwrap();
        let amostras: Vec<f32> = saida.stdout.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
        let esquerdo: Vec<f32> = amostras.iter().step_by(2).skip(12_000).copied().collect();
        assert!(esquerdo.len() >= 4800, "fones sem amostras");
        // Janela de Hann (ganho 1/2): um tom forte não vaza para os vizinhos.
        let n = esquerdo.len() as f32;
        let janela: Vec<f32> = esquerdo
            .iter()
            .enumerate()
            .map(|(i, a)| a * (0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (n - 1.0)).cos()))
            .collect();
        freqs.iter().map(|&f| 2.0 * amplitude(&janela, f as f32) as f64).collect()
    }

    fn sem_captura(&self) {
        esperar(|| no_por_nome(&objetos(&self.iso.amb), "node.name", NOME_CAPTURA).is_none());
        let monitores = objetos(&self.iso.amb).iter().filter(|o| tipo(o, CLIENTE) && props(o)["application.name"] == "pw-cli").count();
        assert_eq!(monitores, 0, "{}: monitor do portão ficou aberto", self.nome);
    }
}

// ── Transmissão: Medicao + ponte + WebRTC ───────────────────────────────────

#[derive(Default)]
struct Registro {
    blocos: usize,
    portao_ms: Vec<f64>,
    inicios: Vec<f64>,
    alto: bool,
}

fn envio(cdp: Arc<Cdp>, canal: u64, reg: Arc<Mutex<Registro>>) -> Envio {
    Box::new(move |b: Vec<u8>| {
        let agora = ms_agora();
        let chegada = f64::from_le_bytes(b[8..16].try_into().unwrap());
        let esquerdo: Vec<f32> = b[16..].chunks_exact(8).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
        let (rms, _) = nivel(&esquerdo);
        {
            let mut r = reg.lock().unwrap();
            r.blocos += 1;
            r.portao_ms.push(agora - chegada);
            if !r.alto && rms > 0.05 {
                r.alto = true;
                r.inicios.push(chegada);
            } else if r.alto && rms < 0.01 {
                r.alto = false;
            }
        }
        cdp.disparar(&format!("__quadro({canal},'{}')", base64(&b)))
    })
}

struct Transmissao {
    medicao: Medicao,
    reg: Arc<Mutex<Registro>>,
}

fn transmitir(tx: &Cliente, rx: &Cliente) -> Transmissao {
    let canal = tx.cdp.avaliar("cliente.abrir()").as_u64().unwrap();
    let reg: Arc<Mutex<Registro>> = Arc::default();
    let medicao = Medicao::iniciar(&tx.iso.amb, &tx.alvo(), tx.sapazana(), Some(envio(tx.cdp.clone(), canal, reg.clone()))).unwrap();
    let oferta = tx.cdp.avaliar("cliente.oferecer(true)");
    let resposta = rx.cdp.avaliar(&format!("cliente.responder({oferta}, false)"));
    tx.cdp.avaliar(&format!("cliente.concluir({resposta})"));
    esperar_por(Duration::from_secs(15), || {
        let (t, r) = (tx.ler(), rx.ler());
        t["estado"] == "connected" && r["estado"] == "connected" && !r["recebidas"]["live"].is_null() && !r["recebidas"]["voz"].is_null() && !t["recebidas"]["voz"].is_null()
    });
    Transmissao { medicao, reg }
}

fn esperar_por(limite: Duration, mut condicao: impl FnMut() -> bool) -> Duration {
    let inicio = Instant::now();
    while !condicao() {
        assert!(inicio.elapsed() < limite, "tempo esgotado ({limite:?})");
        thread::sleep(Duration::from_millis(100));
    }
    inicio.elapsed()
}

fn tom(leitura: &Value, trilha: &str, hz: f64) -> f64 {
    leitura["recebidas"][trilha]["tons"][(hz as u32).to_string()].as_f64().unwrap_or(-1.0)
}

fn presente(v: f64) -> bool {
    v >= TOM_PRESENTE
}

fn ausente(v: f64) -> bool {
    (0.0..TOM_AUSENTE).contains(&v)
}

fn db(v: f64) -> String {
    if v <= 0.0 { "−∞ dB".into() } else { format!("{:.0} dB", 20.0 * v.log10()) }
}

/// Isolamento das trilhas e dos fones, medido no sinal recebido.
fn conferir_trilhas(tx: &Cliente, rx: &Cliente, quando: &str) {
    let (t, r) = (tx.ler(), rx.ler());
    let live = [tx.jogo_hz, tx.voz_hz, rx.jogo_hz, rx.voz_hz].map(|f| tom(&r, "live", f));
    let voz_em_rx = [tx.voz_hz, tx.jogo_hz].map(|f| tom(&r, "voz", f));
    let voz_em_tx = [rx.voz_hz, rx.jogo_hz].map(|f| tom(&t, "voz", f));
    let fones_tx = tx.ouvir_fones(&[tx.jogo_hz, rx.voz_hz]);
    let fones_rx = rx.ouvir_fones(&[tx.voz_hz, tx.jogo_hz]);
    eprintln!(
        "[{quando}] {}→{}: Live em {} = jogo {} | voz {} {} | jogo {} {} | voz {} {}",
        tx.nome,
        rx.nome,
        rx.nome,
        db(live[0]),
        tx.nome,
        db(live[1]),
        rx.nome,
        db(live[2]),
        rx.nome,
        db(live[3])
    );
    eprintln!(
        "[{quando}] trilha de voz: {} recebe voz {} {} (jogo {}); {} recebe voz {} {} (jogo {})",
        rx.nome,
        tx.nome,
        db(voz_em_rx[0]),
        db(voz_em_rx[1]),
        tx.nome,
        rx.nome,
        db(voz_em_tx[0]),
        db(voz_em_tx[1])
    );
    eprintln!(
        "[{quando}] fones de {}: jogo {} e voz recebida {}; fones de {}: voz recebida {} e Live {} (não toca)",
        tx.nome,
        db(fones_tx[0]),
        db(fones_tx[1]),
        rx.nome,
        db(fones_rx[0]),
        db(fones_rx[1])
    );
    assert!(presente(live[0]) && live[1..].iter().all(|&v| ausente(v)), "Live com som errado: {live:?}");
    assert!(presente(voz_em_rx[0]) && ausente(voz_em_rx[1]), "voz de {}: {voz_em_rx:?}", tx.nome);
    assert!(presente(voz_em_tx[0]) && ausente(voz_em_tx[1]), "voz de {}: {voz_em_tx:?}", rx.nome);
    assert!(presente(fones_tx[0]) && presente(fones_tx[1]), "fones de {}: {fones_tx:?}", tx.nome);
    assert!(presente(fones_rx[0]) && ausente(fones_rx[1]), "fones de {}: {fones_rx:?}", rx.nome);
}

// ── Medidas ─────────────────────────────────────────────────────────────────

fn percentis(mut v: Vec<f64>) -> String {
    if v.is_empty() {
        return "sem dados".into();
    }
    v.sort_by(f64::total_cmp);
    let p = |q: f64| v[((v.len() - 1) as f64 * q).round() as usize];
    format!("mín {:.0} · mediana {:.0} · p95 {:.0} · máx {:.0} ms (n = {})", v[0], p(0.5), p(0.95), v[v.len() - 1], v.len())
}

/// Tiques de CPU de um processo e de todos os descendentes.
fn tiques(raiz: u32) -> u64 {
    let mut pais: HashMap<u32, u32> = HashMap::new();
    let mut uso: HashMap<u32, u64> = HashMap::new();
    for e in std::fs::read_dir("/proc").unwrap().flatten() {
        let Ok(pid) = e.file_name().to_string_lossy().parse::<u32>() else { continue };
        let Ok(stat) = std::fs::read_to_string(e.path().join("stat")) else { continue };
        let Some((_, resto)) = stat.rsplit_once(") ") else { continue };
        let campos: Vec<&str> = resto.split(' ').collect();
        pais.insert(pid, campos[1].parse().unwrap_or(0));
        uso.insert(pid, campos[11].parse::<u64>().unwrap_or(0) + campos[12].parse::<u64>().unwrap_or(0));
    }
    let desce = |mut p: u32| {
        while p > 1 {
            if p == raiz {
                return true;
            }
            p = *pais.get(&p).unwrap_or(&0);
        }
        false
    };
    uso.iter().filter(|(p, _)| desce(**p)).map(|(_, t)| t).sum()
}

struct Cpu(Vec<(String, u32, u64)>, Instant);

impl Cpu {
    fn comecar(alvos: Vec<(String, u32)>) -> Cpu {
        Cpu(alvos.into_iter().map(|(n, p)| (n, p, tiques(p))).collect(), Instant::now())
    }

    fn relatar(&self) {
        let seg = self.1.elapsed().as_secs_f64();
        for (nome, pid, antes) in &self.0 {
            // Tiques de 10 ms (CLK_TCK = 100 no Linux).
            let pct = (tiques(*pid).saturating_sub(*antes)) as f64 / seg;
            eprintln!("  CPU {nome}: {pct:.1}% de um núcleo");
        }
    }
}

fn relatar_estagios(tx: &Cliente, rx: &Cliente, trans: &Transmissao, atrasos: &[f64]) {
    let (t, r) = (tx.ler(), rx.ler());
    let p = &t["ponte"];
    let live = &r["rtp"]["live"];
    let f = |v: &Value| v.as_f64().unwrap_or(f64::NAN);
    let amostras_ms = |v: &Value| f(v) / 48.0;
    // Quantum do grafo privado na captura (coluna QUANT do pw-top, última leitura).
    let top = tx.iso.amb.comando("pw-top").args(["-b", "-n", "3"]).stdout(Stdio::piped()).output().unwrap();
    // Seguidores aparecem com "+" ou "=" depois do driver que os conduz.
    let mut driver = None;
    let mut quantum = "desconhecido".to_owned();
    for l in String::from_utf8_lossy(&top.stdout).lines().filter(|l| l.starts_with('R')) {
        let q = l.split_whitespace().nth(2).and_then(|q| q.parse::<f64>().ok());
        if !l.contains(" + ") && !l.contains(" = ") {
            driver = q;
        } else if let (true, Some(q)) = (l.contains(NOME_CAPTURA), driver) {
            quantum = format!("{q} amostras ({:.1} ms)", q / 48.0);
        }
    }
    eprintln!("Estágios {}→{} (não somar: cada um é medido à parte)", tx.nome, rx.nome);
    eprintln!("  captura (pw-cat): quantum do grafo {quantum}; o atraso da captura não é medido");
    eprintln!("  portão (Rust): {}", percentis(trans.reg.lock().unwrap().portao_ms.clone()));
    eprintln!(
        "  ponte até a página de {} (inclui portão, média móvel): {:.0} ms; blocos {} recebidos, {} perdidos",
        tx.nome,
        f(&p["atrasoMs"]),
        p["recebidos"],
        p["perdidos"]
    );
    eprintln!(
        "  fila da trilha em {}: {:.0} ms em média no último segundo; {} faltas de dados somando {:.0} ms (maior {:.0} ms); {} descartes",
        tx.nome,
        f(&p["filaMs"]),
        p["faltas"],
        f(&p["faltaMs"]),
        f(&p["maiorFaltaMs"]),
        p["descartes"]
    );
    eprintln!(
        "  transporte até {}: buffer do WebRTC {:.0} ms; RTT {:.1} ms; jitter {:.1} ms; pacotes {} recebidos, {} perdidos",
        rx.nome,
        f(&live["jitterBufferDelay"]) / f(&live["jitterBufferEmittedCount"]) * 1000.0,
        f(&r["par"]["rttMs"]),
        f(&live["jitter"]) * 1000.0,
        live["packetsReceived"],
        live["packetsLost"]
    );
    eprintln!(
        "  faltas no receptor {} (17e): {} ocultações somando {:.0} ms, das quais {:.0} ms em silêncio; {:.0} ms recebidos",
        rx.nome,
        live["concealmentEvents"],
        amostras_ms(&live["concealedSamples"]),
        amostras_ms(&live["silentConcealedSamples"]),
        amostras_ms(&live["totalSamplesReceived"])
    );
    eprintln!("  ponta a ponta (chegada no Rust → início do som em {}): {}", rx.nome, percentis(atrasos.to_vec()));
    eprintln!("  par de candidatos: {} ↔ {}", r["par"]["local"], r["par"]["remoto"]);
}

/// Liga e desliga o jogo e mede, em cada início, da chegada do bloco ao Rust
/// até o receptor detectar o som. Medido direto, sem somar estágios.
fn medir_atraso(tx: &Cliente, rx: &Cliente, trans: &Transmissao) -> Vec<f64> {
    let desde = ms_agora();
    for _ in 0..10 {
        tx.jogo.mudo.store(true, Ordering::Relaxed);
        thread::sleep(Duration::from_millis(500));
        tx.jogo.mudo.store(false, Ordering::Relaxed);
        thread::sleep(Duration::from_millis(500));
    }
    thread::sleep(Duration::from_millis(500));
    let rust: Vec<f64> = trans.reg.lock().unwrap().inicios.iter().copied().filter(|&t| t > desde).collect();
    let pagina: Vec<f64> = serde_json::from_value(rx.cdp.avaliar("cliente.inicios('live')")).unwrap();
    let atrasos: Vec<f64> =
        rust.iter().filter_map(|&t| pagina.iter().find(|&&p| p > t && p < t + 1000.0).map(|p| p - t)).collect();
    assert!(atrasos.len() >= 8, "poucos inícios casados: Rust {}, página {}", rust.len(), pagina.len());
    atrasos
}

fn parar(tx: &Cliente, rx: &Cliente, trans: Transmissao) {
    trans.medicao.parar();
    let blocos = trans.reg.lock().unwrap().blocos;
    tx.cdp.avaliar("cliente.desligar()");
    rx.cdp.avaliar("cliente.desligar()");
    thread::sleep(Duration::from_millis(300));
    assert_eq!(trans.reg.lock().unwrap().blocos, blocos, "bloco entregue depois de parar");
    tx.sem_captura();
    for c in [tx, rx] {
        let udp = rodar_ns(c.ns, "ss -Hanu");
        assert!(udp.trim().is_empty(), "{}: soquetes UDP abertos depois de desligar:\n{udp}", c.nome);
    }
}

// ── O teste ─────────────────────────────────────────────────────────────────

struct Pasta(PathBuf);

impl Drop for Pasta {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn construir_pagina() -> Pasta {
    let desktop = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let pasta = Pasta(std::env::temp_dir().join(format!("sapazana-pagina-{}", std::process::id())));
    let ok = Command::new(desktop.join("../../node_modules/.bin/vite"))
        .args(["build", "src/diagnostico/rede", "--emptyOutDir", "--logLevel", "warn", "--outDir"])
        .arg(&pasta.0)
        .current_dir(desktop)
        .status()
        .unwrap()
        .success();
    assert!(ok, "página de teste não compilou");
    pasta
}

/// Soquetes na rede do computador que pertencem a processos deste teste.
/// Outros programas da criadora abrem portas a qualquer momento: não contam.
fn soquetes_do_teste_no_host() -> Vec<String> {
    let saida = Command::new("ss").args(["-Hapntu"]).output().unwrap();
    let eu = std::process::id();
    String::from_utf8_lossy(&saida.stdout)
        .lines()
        .filter(|l| {
            l.split("pid=").skip(1).filter_map(|r| r.split(|c: char| !c.is_ascii_digit()).next()?.parse::<u32>().ok()).any(|pid| {
                pid != eu && descende_de(pid, eu) == Some(true)
            })
        })
        .map(str::to_owned)
        .collect()
}

fn restos(marca: &str) -> Vec<String> {
    let saida = Command::new("pgrep").args(["-af", marca]).output().unwrap();
    String::from_utf8_lossy(&saida.stdout).lines().map(str::to_owned).collect()
}

#[test]
#[ignore = "lento: Chromium e duas redes virtuais (1.1e.4b)"]
fn dois_clientes_em_redes_virtuais() {
    for p in ["chromium", "unshare", "nsenter", "ip", "ss", "python3", "pipewire-pulse", "mkfifo"] {
        assert!(Command::new("sh").args(["-c", &format!("command -v {p}")]).stdout(Stdio::null()).status().unwrap().success(), "falta {p}");
    }
    let pagina = construir_pagina();
    let marca = format!("sapazana-pw-{}-", std::process::id());
    {
        let rede = Rede::criar();
        let mut a = Cliente::abrir("A", rede.a(), &pagina.0, 440.0, 550.0);
        let b = Cliente::abrir("B", rede.b(), &pagina.0, 660.0, 880.0);

        // ── Rodada 1: A transmite, B assiste ──
        let trans = transmitir(&a, &b);
        let cpu = Cpu::comecar(vec![
            ("Chromium A (transmite)".into(), a.navegador.id()),
            ("Chromium B (recebe)".into(), b.navegador.id()),
            ("pw-cat da captura de A".into(), travar(&trans.medicao.0.filho).id()),
            ("teste em Rust (os dois clientes, portão e ponte)".into(), std::process::id()),
        ]);
        thread::sleep(Duration::from_secs(3));
        conferir_trilhas(&a, &b, "estável");
        let no_host = soquetes_do_teste_no_host();
        assert!(no_host.is_empty(), "soquetes do teste na rede do computador: {no_host:?}");
        eprintln!("Uso em {:.1} s de envio:", cpu.1.elapsed().as_secs_f64());
        cpu.relatar();

        // Fonte em silêncio com a chamada ativa: a Live fica em silêncio, mas os dados seguem.
        a.jogo.mudo.store(true, Ordering::Relaxed);
        thread::sleep(Duration::from_millis(1500));
        let blocos = trans.reg.lock().unwrap().blocos;
        thread::sleep(Duration::from_millis(1000));
        let r = b.ler();
        let novos = trans.reg.lock().unwrap().blocos - blocos;
        let rms = r["recebidas"]["live"]["rms"].as_f64().unwrap();
        let fones_a = a.ouvir_fones(&[a.jogo_hz, b.voz_hz]);
        eprintln!(
            "[jogo de A mudo] Live em B: RMS {} com {novos} blocos chegando em 1 s; voz de A em B {}; fones de A: jogo {} e voz de B {}",
            db(rms),
            db(tom(&r, "voz", a.voz_hz)),
            db(fones_a[0]),
            db(fones_a[1])
        );
        assert!(rms < SILENCIO && novos >= 40, "silêncio da fonte não pode virar falta de dados");
        assert!(presente(tom(&r, "voz", a.voz_hz)) && presente(fones_a[1]) && ausente(fones_a[0]));
        a.jogo.mudo.store(false, Ordering::Relaxed);

        let atrasos = medir_atraso(&a, &b, &trans);
        relatar_estagios(&a, &b, &trans, &atrasos);

        // Troca de saída virtual: a captura segue o fluxo do jogo.
        let objs = objetos(&a.iso.amb);
        let jogo_no = no_por_pid(&objs, a.jogo.pid()).unwrap();
        let fones2 = no_por_nome(&objs, "node.name", "fones-2").unwrap();
        assert!(a
            .iso
            .amb
            .comando("pw-metadata")
            .args(["-n", "default", &jogo_no["id"].to_string(), "target.object", &props(&fones2)["object.serial"].to_string()])
            .stdout(Stdio::null())
            .status()
            .unwrap()
            .success());
        let fones2_id = fones2["id"].as_u64().unwrap();
        esperar(|| destinos(&objetos(&a.iso.amb), jogo_no["id"].as_u64().unwrap()).contains(&fones2_id));
        thread::sleep(Duration::from_millis(1500));
        let r = b.ler();
        eprintln!(
            "[saída de A trocada] ativa {}; Live em B: jogo {} | voz de B {}",
            trans.medicao.leitura().ativa,
            db(tom(&r, "live", a.jogo_hz)),
            db(tom(&r, "live", b.voz_hz))
        );
        assert!(trans.medicao.leitura().ativa && presente(tom(&r, "live", a.jogo_hz)) && ausente(tom(&r, "live", b.voz_hz)));

        // Fonte encerrada: para, avisa, e nada de outra fonte entra na Live.
        a.jogo.fechar();
        esperar(|| !trans.medicao.leitura().ativa);
        assert_eq!(trans.medicao.leitura().motivo, Some("fonte-sumiu"));
        let blocos = trans.reg.lock().unwrap().blocos;
        thread::sleep(Duration::from_millis(1500));
        let r = b.ler();
        eprintln!(
            "[jogo de A fechado] motivo fonte-sumiu; blocos depois: {}; Live em B: RMS {}; voz de A em B {}",
            trans.reg.lock().unwrap().blocos - blocos,
            db(r["recebidas"]["live"]["rms"].as_f64().unwrap()),
            db(tom(&r, "voz", a.voz_hz))
        );
        assert_eq!(trans.reg.lock().unwrap().blocos, blocos);
        assert!(r["recebidas"]["live"]["rms"].as_f64().unwrap() < SILENCIO);
        parar(&a, &b, trans);
        a.jogo = Tom::tocar(&a.iso.amb, a.jogo_hz as f32, "Jogo A");
        a.esperar_jogo_tocando();

        // ── Rodada 2: papéis invertidos, B transmite e A assiste ──
        let trans = transmitir(&b, &a);
        thread::sleep(Duration::from_secs(3));
        conferir_trilhas(&b, &a, "invertido");
        let atrasos = medir_atraso(&b, &a, &trans);
        relatar_estagios(&b, &a, &trans, &atrasos);

        // Desconexão: o enlace virtual cai e volta.
        let antes = a.ler()["rtp"]["live"]["packetsReceived"].as_u64().unwrap();
        rodar_ns(rede.a(), "ip link set va down");
        let caiu = esperar_por(Duration::from_secs(30), || a.ler()["estado"] != "connected");
        let durante = a.ler()["rtp"]["live"]["packetsReceived"].as_u64().unwrap();
        thread::sleep(Duration::from_secs(1));
        let parado = a.ler()["rtp"]["live"]["packetsReceived"].as_u64().unwrap() == durante;
        let estado = a.ler()["estado"].clone();
        rodar_ns(rede.a(), "ip link set va up");
        let voltou = esperar_por(Duration::from_secs(30), || a.ler()["estado"] == "connected" && b.ler()["estado"] == "connected");
        thread::sleep(Duration::from_millis(1500));
        let r = a.ler();
        eprintln!(
            "[enlace caiu] A percebeu em {:.1} s (estado {estado}); pacotes antes {antes}, sem pacotes novos: {parado}; voltou em {:.1} s; Live em A: jogo {} | voz de A {}",
            caiu.as_secs_f64(),
            voltou.as_secs_f64(),
            db(tom(&r, "live", b.jogo_hz)),
            db(tom(&r, "live", a.voz_hz))
        );
        assert!(parado && presente(tom(&r, "live", b.jogo_hz)) && ausente(tom(&r, "live", a.voz_hz)));

        // Parada e retomada com nova autorização (canal e medição novos).
        let reg_antigo = trans.reg.clone();
        parar(&b, &a, trans);
        let blocos_antigos = reg_antigo.lock().unwrap().blocos;
        let trans = transmitir(&b, &a);
        thread::sleep(Duration::from_secs(2));
        conferir_trilhas(&b, &a, "retomada");
        assert_eq!(reg_antigo.lock().unwrap().blocos, blocos_antigos, "a autorização antiga não pode voltar a enviar");
        parar(&b, &a, trans);
        drop(b);
        drop(a);
    }
    let sobra = restos(&marca);
    assert!(sobra.is_empty(), "processos que ficaram: {sobra:?}");
    assert!(!std::fs::read_dir(std::env::temp_dir()).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with(&marca)));
    let no_host = soquetes_do_teste_no_host();
    eprintln!("Depois do teste: nenhum processo ou pasta do teste; soquetes do teste na rede do computador: {no_host:?}");
    assert!(no_host.is_empty());
}
