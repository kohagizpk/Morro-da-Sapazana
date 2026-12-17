//! Prova com PipeWire e WirePlumber isolados numa pasta temporária.
//! Sem placas de som reais (monitores desligados) e sem tocar a sessão da
//! criadora. Pulado se o PipeWire não estiver instalado.
//!
//! Para ver as medições: cargo test isolado -- --nocapture

use super::super::*;
use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};

/// 1.1e.4b: dois clientes em redes virtuais (ignorado por padrão).
mod rede;

const CONF_PW: &str = r#"
context.properties = { core.daemon = true core.name = pipewire-0 support.dbus = false default.clock.rate = 48000 }
context.spa-libs = { audio.convert.* = audioconvert/libspa-audioconvert support.* = support/libspa-support }
context.modules = [
  { name = libpipewire-module-protocol-native }
  { name = libpipewire-module-access }
  { name = libpipewire-module-metadata }
  { name = libpipewire-module-spa-node-factory }
  { name = libpipewire-module-client-node }
  { name = libpipewire-module-adapter }
  { name = libpipewire-module-link-factory }
  { name = libpipewire-module-profiler }
]
context.objects = [
  { factory = spa-node-factory args = { factory.name = support.node.driver node.name = Dummy-Driver node.group = pipewire.dummy priority.driver = 20000 } }
  { factory = adapter args = { factory.name = support.null-audio-sink node.name = fones-virtuais media.class = Audio/Sink audio.position = [ FL FR ] priority.session = 2000 } }
  { factory = adapter args = { factory.name = support.null-audio-sink node.name = fones-2 media.class = Audio/Sink audio.position = [ FL FR ] priority.session = 1000 } }
]
"#;

const CONF_WP: &str = r#"
wireplumber.profiles = {
  main = {
    monitor.alsa = disabled
    monitor.alsa-midi = disabled
    monitor.bluez = disabled
    monitor.bluez-midi = disabled
    monitor.v4l2 = disabled
    monitor.libcamera = disabled
    support.dbus = disabled
    support.reserve-device = disabled
    support.portal-permissionstore = disabled
    hooks.device.profile.state = disabled
    hooks.device.routes.state = disabled
    hooks.default-nodes.state = disabled
    hooks.stream.state = disabled
  }
}
"#;

struct Isolado {
    pasta: std::path::PathBuf,
    daemons: Vec<Child>,
    amb: Ambiente,
}

impl Drop for Isolado {
    fn drop(&mut self) {
        for d in self.daemons.iter_mut().rev() {
            let _ = d.kill();
            let _ = d.wait();
        }
        let _ = std::fs::remove_dir_all(&self.pasta);
    }
}

fn existe(programa: &str) -> bool {
    Command::new(programa).arg("--version").stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok()
}

fn montar() -> Option<Isolado> {
    if !["pipewire", "wireplumber", "pw-dump", "pw-cat", "pw-link", "pw-metadata"].iter().all(|p| existe(p)) {
        eprintln!("PipeWire ausente: teste isolado pulado");
        return None;
    }
    // Uma pasta por teste: os testes isolados podem rodar ao mesmo tempo.
    static CONTADOR: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let n = CONTADOR.fetch_add(1, Ordering::Relaxed);
    let pasta = std::env::temp_dir().join(format!("sapazana-pw-{}-{n}", std::process::id()));
    let _ = std::fs::remove_dir_all(&pasta);
    let conf_wp = pasta.join("casa/.config/wireplumber/wireplumber.conf.d");
    for p in [pasta.join("run"), pasta.join("casa/.local/state"), conf_wp.clone()] {
        std::fs::create_dir_all(&p).unwrap();
    }
    std::fs::write(pasta.join("pw.conf"), CONF_PW).unwrap();
    std::fs::write(conf_wp.join("90-isolado.conf"), CONF_WP).unwrap();
    let texto = |p: &str| pasta.join(p).to_string_lossy().into_owned();
    let vars = vec![
        ("PATH".into(), std::env::var("PATH").unwrap_or_default()),
        ("HOME".into(), texto("casa")),
        ("XDG_CONFIG_HOME".into(), texto("casa/.config")),
        ("XDG_STATE_HOME".into(), texto("casa/.local/state")),
        ("XDG_DATA_HOME".into(), texto("casa/.local/share")),
        ("XDG_RUNTIME_DIR".into(), texto("run")),
        ("PIPEWIRE_RUNTIME_DIR".into(), texto("run")),
    ];
    let amb = Ambiente(Some(vars));
    let mut iso = Isolado { pasta: pasta.clone(), daemons: Vec::new(), amb };
    let pw = iso.amb.comando("pipewire").args(["-c", &texto("pw.conf")]).stdout(Stdio::null()).spawn().unwrap();
    iso.daemons.push(pw);
    esperar(|| iso.amb.dump().is_ok());
    let wp = iso.amb.comando("wireplumber").stdout(Stdio::null()).spawn().unwrap();
    iso.daemons.push(wp);
    esperar(|| metadado_padrao(&iso.amb).iter().any(|(k, _)| k == "default.audio.sink"));
    Some(iso)
}

fn esperar(mut condicao: impl FnMut() -> bool) {
    let limite = Instant::now() + Duration::from_secs(10);
    while !condicao() {
        assert!(Instant::now() < limite, "tempo esgotado");
        thread::sleep(Duration::from_millis(50));
    }
}

/// Um aplicativo de teste tocando um tom. `mudo` mantém o fluxo aberto em silêncio.
struct Tom {
    filho: Child,
    mudo: Arc<AtomicBool>,
}

impl Tom {
    fn tocar(amb: &Ambiente, freq: f32, nome: &str) -> Tom {
        let mut filho = amb
            .comando("pw-cat")
            .args(["--playback", "--raw", "--format", "f32", "--channels", "2", "--rate", "48000"])
            .args(["-P", &format!("{{ application.name = \"{nome}\" }}"), "-"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        let mut entrada = filho.stdin.take().unwrap();
        let mudo = Arc::new(AtomicBool::new(false));
        let m = mudo.clone();
        thread::spawn(move || {
            let mut n = 0u64;
            loop {
                let mut bloco = Vec::with_capacity(480 * 8);
                for _ in 0..480 {
                    let v = if m.load(Ordering::Relaxed) { 0.0 } else { 0.3 * (2.0 * std::f32::consts::PI * freq * n as f32 / 48_000.0).sin() };
                    n += 1;
                    bloco.extend_from_slice(&v.to_le_bytes());
                    bloco.extend_from_slice(&v.to_le_bytes());
                }
                if entrada.write_all(&bloco).is_err() {
                    break;
                }
            }
        });
        Tom { filho, mudo }
    }

    fn pid(&self) -> u32 {
        self.filho.id()
    }

    fn fechar(&mut self) {
        let _ = self.filho.kill();
        let _ = self.filho.wait();
    }
}

impl Drop for Tom {
    fn drop(&mut self) {
        self.fechar();
    }
}

fn objetos(amb: &Ambiente) -> Vec<Value> {
    amb.dump().unwrap().as_array().unwrap().clone()
}

fn no_por_nome(objs: &[Value], chave: &str, valor: &str) -> Option<Value> {
    objs.iter().find(|o| tipo(o, NO) && props(o)[chave].as_str() == Some(valor)).cloned()
}

fn no_por_pid(objs: &[Value], pid: u32) -> Option<Value> {
    objs.iter().find(|o| tipo(o, NO) && pid_de(objs, o) == Some(pid)).cloned()
}

/// Ids dos nós que recebem ligações vindas de `de`.
fn destinos(objs: &[Value], de: u64) -> Vec<u64> {
    let mut v: Vec<u64> = objs
        .iter()
        .filter(|o| tipo(o, LIGACAO) && o["info"]["output-node-id"].as_u64() == Some(de))
        .filter_map(|o| o["info"]["input-node-id"].as_u64())
        .collect();
    v.sort();
    v.dedup();
    v
}

fn metadado_padrao(amb: &Ambiente) -> Vec<(String, String)> {
    let Ok(dump) = amb.dump() else { return Vec::new() };
    let mut v: Vec<(String, String)> = dump
        .as_array()
        .into_iter()
        .flatten()
        .filter(|o| o["props"]["metadata.name"].as_str() == Some("default"))
        .flat_map(|o| o["metadata"].as_array().cloned().unwrap_or_default())
        .filter_map(|m| Some((m["key"].as_str()?.to_owned(), m["value"].to_string())))
        .filter(|(k, _)| k.starts_with("default."))
        .collect();
    v.sort();
    v
}

/// Amplitude de 440 e 880 Hz na saída local (monitor dos fones virtuais).
fn ouvir_saida(amb: &Ambiente, serial_saida: u64) -> [f32; 2] {
    let saida = amb
        .comando("pw-cat")
        .args(["--record", "--raw", "--format", "f32", "--channels", "2", "--rate", "48000", "-n", "24000"])
        .args(["--target", &serial_saida.to_string(), "-P", "{ stream.capture.sink = true }", "-"])
        .output()
        .unwrap();
    let amostras: Vec<f32> = saida.stdout.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    let esquerdo: Vec<f32> = amostras.iter().step_by(2).skip(12_000).copied().collect();
    assert!(esquerdo.len() >= 4800, "saída sem amostras");
    [amplitude(&esquerdo, 440.0), amplitude(&esquerdo, 880.0)]
}

fn ler_estavel(m: &Medicao) -> Leitura {
    thread::sleep(Duration::from_millis(600));
    m.leitura()
}

#[test]
fn captura_seletiva_no_pipewire_isolado() {
    let Some(iso) = montar() else { return };
    let amb = &iso.amb;
    let padrao_antes = metadado_padrao(amb);

    let mut jogo = Tom::tocar(amb, 440.0, "Jogo de teste");
    let voz = Tom::tocar(amb, 880.0, "Voz recebida");
    let fones = no_por_nome(&objetos(amb), "node.name", "fones-virtuais").unwrap();
    let fones_id = fones["id"].as_u64().unwrap();
    esperar(|| {
        let objs = objetos(amb);
        [jogo.pid(), voz.pid()]
            .iter()
            .all(|&p| no_por_pid(&objs, p).is_some_and(|n| destinos(&objs, n["id"].as_u64().unwrap()) == [fones_id]))
    });

    // 1. A saída local recebe os dois tons.
    let serial_fones = num(&props(&fones)["object.serial"]).unwrap();
    let local = ouvir_saida(amb, serial_fones);
    eprintln!("saída local: 440 Hz = {:.3}, 880 Hz = {:.3}", local[0], local[1]);
    assert!((local[0] - 0.3).abs() < 0.03 && (local[1] - 0.3).abs() < 0.03);

    // 2. A lista: a "voz" faz o papel do Sapazana e nem aparece.
    let lista = candidatos(&amb.dump().unwrap(), |pid| descende_de(pid, voz.pid()));
    let nomes: Vec<_> = lista.iter().map(|c| (c.identidade.nome.as_str(), c.recusa)).collect();
    assert_eq!(nomes, vec![("Jogo de teste", None)]);
    let alvo = lista[0].identidade.clone();
    let ninguem = |_: u32| Some(false);

    // 3. A captura recebe só o jogo.
    let medicao = Medicao::iniciar(amb, &alvo, ninguem, None).unwrap();
    let l = ler_estavel(&medicao);
    eprintln!("captura com os dois tons: 440 Hz = {:.3}, 880 Hz = {:.4}, RMS = {:.3}", l.tons[0], l.tons[1], l.rms);
    assert!(l.ativa && (l.tons[0] - 0.3).abs() < 0.03 && l.tons[1] < 0.005);

    // 4. Jogo em silêncio (fluxo aberto) e voz tocando: captura em silêncio.
    jogo.mudo.store(true, Ordering::Relaxed);
    let l = ler_estavel(&medicao);
    eprintln!("jogo pausado com fluxo ativo: RMS = {:.5}, pico = {:.5}", l.rms, l.pico);
    assert!(l.ativa && l.rms < 0.001 && l.pico < 0.001);
    jogo.mudo.store(false, Ordering::Relaxed);

    // 5. Troca de saída do jogo: a captura acompanha o fluxo, não a saída.
    let objs = objetos(amb);
    let jogo_no = no_por_pid(&objs, jogo.pid()).unwrap();
    let fones2 = no_por_nome(&objs, "node.name", "fones-2").unwrap();
    let status = amb
        .comando("pw-metadata")
        .args(["-n", "default", &jogo_no["id"].to_string(), "target.object", &props(&fones2)["object.serial"].to_string()])
        .stdout(Stdio::null())
        .status()
        .unwrap();
    assert!(status.success());
    let fones2_id = fones2["id"].as_u64().unwrap();
    esperar(|| destinos(&objetos(amb), jogo_no["id"].as_u64().unwrap()).contains(&fones2_id));
    let l = ler_estavel(&medicao);
    eprintln!("depois da troca de saída: 440 Hz = {:.3}, 880 Hz = {:.4}", l.tons[0], l.tons[1]);
    assert!(l.ativa && (l.tons[0] - 0.3).abs() < 0.03 && l.tons[1] < 0.005);

    // 6. Fechar a fonte encerra a captura; nada passa para outra fonte.
    jogo.fechar();
    esperar(|| !medicao.leitura().ativa);
    assert_eq!(medicao.leitura().motivo, Some("fonte-sumiu"));
    let novo = Tom::tocar(amb, 440.0, "Jogo de teste");
    esperar(|| no_por_pid(&objetos(amb), novo.pid()).is_some_and(|n| !destinos(&objetos(amb), n["id"].as_u64().unwrap()).is_empty()));
    let objs = objetos(amb);
    assert!(no_por_nome(&objs, "node.name", NOME_CAPTURA).is_none(), "a captura não pode continuar");
    assert_eq!(Medicao::iniciar(amb, &alvo, ninguem, None).err(), Some("fonte-sumiu"), "identidade antiga não vale para o novo fluxo");

    // 7. Parar limpa a captura e preserva as ligações e padrões do sistema.
    let alvo_novo = candidatos(&amb.dump().unwrap(), ninguem)
        .into_iter()
        .find(|c| c.identidade.pid == Some(novo.pid()))
        .unwrap()
        .identidade;
    let medicao = Medicao::iniciar(amb, &alvo_novo, ninguem, None).unwrap();
    assert!(ler_estavel(&medicao).ativa);
    medicao.parar();
    assert!(!medicao.leitura().ativa && medicao.leitura().motivo.is_none());
    esperar(|| no_por_nome(&objetos(amb), "node.name", NOME_CAPTURA).is_none());
    let objs = objetos(amb);
    let novo_id = no_por_pid(&objs, novo.pid()).unwrap()["id"].as_u64().unwrap();
    let voz_id = no_por_pid(&objs, voz.pid()).unwrap()["id"].as_u64().unwrap();
    assert_eq!(destinos(&objs, novo_id), [fones_id]);
    assert_eq!(destinos(&objs, voz_id), [fones_id]);
    assert_eq!(metadado_padrao(amb), padrao_antes);
}

/// 1.1e.4a · Blocos entregues à ponte, com a hora da entrega (ms desde 1970).
type Chegadas = Arc<Mutex<Vec<(f64, Vec<u8>)>>>;

fn ms_agora() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs_f64() * 1000.0
}

fn ponte(chegadas: &Chegadas) -> Envio {
    let c = chegadas.clone();
    Box::new(move |b| {
        c.lock().unwrap().push((ms_agora(), b));
        true
    })
}

fn esquerdo(blocos: &[(f64, Vec<u8>)]) -> Vec<f32> {
    blocos
        .iter()
        .flat_map(|(_, b)| b[16..].chunks_exact(8).map(|a| f32::from_le_bytes([a[0], a[1], a[2], a[3]])))
        .collect()
}

/// Congela ou retoma o monitor da medição (processo filho dela).
fn sinal_no_monitor(m: &Medicao, sinal: &str) {
    let pid = travar(&m.0.monitor).as_ref().expect("monitor").id();
    assert!(Command::new("kill").args([sinal, &pid.to_string()]).status().unwrap().success());
}

fn atrasos(blocos: &[(f64, Vec<u8>)]) -> Vec<f64> {
    let mut a: Vec<f64> = blocos.iter().map(|(t, b)| t - f64::from_le_bytes(b[8..16].try_into().unwrap())).collect();
    a.sort_by(f64::total_cmp);
    a
}

/// Blocos entregues que chegaram ao Rust depois de `ms`.
fn chegados_depois(blocos: &[(f64, Vec<u8>)], ms: f64) -> usize {
    blocos.iter().filter(|(_, b)| f64::from_le_bytes(b[8..16].try_into().unwrap()) > ms).count()
}

fn seqs_continuas(blocos: &[(f64, Vec<u8>)]) -> bool {
    let s: Vec<u64> = blocos.iter().map(|(_, b)| u64::from_le_bytes(b[..8].try_into().unwrap())).collect();
    s.windows(2).all(|w| w[1] == w[0] + 1)
}

fn so_jogo(blocos: &[(f64, Vec<u8>)]) {
    for janela in esquerdo(blocos).chunks_exact(4800) {
        let (a440, a880) = (amplitude(janela, 440.0), amplitude(janela, 880.0));
        assert!((a440 - 0.3).abs() < 0.03 && a880 < 0.005, "440 Hz = {a440:.3}, 880 Hz = {a880:.4}");
    }
}

#[test]
fn ponte_com_portao_no_pipewire_isolado() {
    let Some(iso) = montar() else { return };
    let amb = &iso.amb;
    let mut jogo = Tom::tocar(amb, 440.0, "Jogo de teste");
    let voz = Tom::tocar(amb, 880.0, "Voz recebida");
    esperar(|| {
        let objs = objetos(amb);
        [jogo.pid(), voz.pid()]
            .iter()
            .all(|&p| no_por_pid(&objs, p).is_some_and(|n| !destinos(&objs, n["id"].as_u64().unwrap()).is_empty()))
    });
    let lista = candidatos(&amb.dump().unwrap(), |pid| descende_de(pid, voz.pid()));
    let alvo = lista[0].identidade.clone();
    let ninguem = |_: u32| Some(false);

    // 1. Grafo estável: o som autorizado segue contínuo, só com o jogo.
    let chegadas: Chegadas = Arc::default();
    let medicao = Medicao::iniciar(amb, &alvo, ninguem, Some(ponte(&chegadas))).unwrap();
    thread::sleep(Duration::from_millis(3000));
    let blocos = chegadas.lock().unwrap().clone();
    assert!(blocos.len() >= 120, "poucos blocos em 3 s: {}", blocos.len());
    assert!(seqs_continuas(&blocos), "blocos fora de ordem ou perdidos");
    let a = atrasos(&blocos);
    eprintln!(
        "grafo estável: {} blocos em 3 s; atraso do portão min {:.0} ms, mediana {:.0} ms, máx {:.0} ms",
        blocos.len(),
        a[0],
        a[a.len() / 2],
        a[a.len() - 1]
    );
    so_jogo(&blocos[blocos.len() - 100..]);

    // 2. Monitor congelado durante uma ligação relâmpago da voz na captura,
    // com o jogo mudo: nada sai enquanto ele não lê os eventos, e ao voltar
    // ele vê a ligação já desfeita e para tudo. A conferência completa (a cada
    // 100 ms) às vezes pega a ligação antes, o que também é seguro; repete até
    // o monitor congelado ser o único a vê-la.
    jogo.mudo.store(true, Ordering::Relaxed);
    let (mut medicao, mut chegadas) = (medicao, chegadas);
    for tentativa in 1.. {
        thread::sleep(Duration::from_millis(500));
        let desde = chegadas.lock().unwrap().len();
        let congelou = ms_agora();
        sinal_no_monitor(&medicao, "-STOP");
        let objs = objetos(amb);
        let voz_id = no_por_pid(&objs, voz.pid()).unwrap()["id"].as_u64().unwrap() as u32;
        let cap_id = no_por_nome(&objs, "node.name", NOME_CAPTURA).unwrap()["id"].as_u64().unwrap() as u32;
        let (saida, entrada) = (portas(&objs, voz_id, "out")[0].0, portas(&objs, cap_id, "in")[0].0);
        assert!(amb.ligar(saida, entrada));
        thread::sleep(Duration::from_millis(60));
        // Falha se a conferência já parou a captura (a ligação some com ela).
        let desfeita = amb.comando("pw-link").args(["-d", &saida.to_string(), &entrada.to_string()]).status().unwrap().success();
        thread::sleep(Duration::from_millis(500));
        let novos = chegados_depois(&chegadas.lock().unwrap(), congelou);
        assert_eq!(novos, 0, "com o monitor congelado, nada novo pode sair");
        // Parada pela conferência: o monitor já foi encerrado junto.
        let pela_conferencia = !medicao.leitura().ativa;
        let retomado = Instant::now();
        if !pela_conferencia {
            sinal_no_monitor(&medicao, "-CONT");
        }
        esperar(|| !medicao.leitura().ativa);
        assert_eq!(medicao.leitura().motivo, Some("ligacao-estranha"));
        let total = chegadas.lock().unwrap().len();
        thread::sleep(Duration::from_millis(400));
        let depois = chegadas.lock().unwrap().clone();
        assert_eq!(depois.len(), total, "nada sai depois de parar");
        let (_, pico) = nivel(&esquerdo(&depois[desde..]));
        assert!(pico < 0.001, "som indevido chegou à ponte (pico {pico})");
        if !pela_conferencia {
            assert!(desfeita);
            eprintln!(
                "tentativa {tentativa}: monitor congelado 560 ms com ligação relâmpago, 0 blocos entregues; retomado, parou em {} ms",
                retomado.elapsed().as_millis()
            );
            break;
        }
        eprintln!("tentativa {tentativa}: a conferência completa pegou a ligação antes do monitor; 0 blocos entregues");
        assert!(tentativa < 10, "a conferência sempre pegou a ligação antes");
        chegadas = Arc::default();
        medicao = Medicao::iniciar(amb, &alvo, ninguem, Some(ponte(&chegadas))).unwrap();
        esperar(|| chegadas.lock().unwrap().len() >= 10);
    }

    // 3. Monitor congelado por muito tempo: o envio para com aviso.
    jogo.mudo.store(false, Ordering::Relaxed);
    let chegadas: Chegadas = Arc::default();
    let medicao = Medicao::iniciar(amb, &alvo, ninguem, Some(ponte(&chegadas))).unwrap();
    esperar(|| chegadas.lock().unwrap().len() >= 10);
    let congelou = ms_agora();
    sinal_no_monitor(&medicao, "-STOP");
    esperar(|| !medicao.leitura().ativa);
    assert_eq!(medicao.leitura().motivo, Some("monitor-atrasado"));
    assert_eq!(chegados_depois(&chegadas.lock().unwrap(), congelou), 0);

    // 4. Monitor encerrado: para e avisa.
    let chegadas: Chegadas = Arc::default();
    let medicao = Medicao::iniciar(amb, &alvo, ninguem, Some(ponte(&chegadas))).unwrap();
    esperar(|| chegadas.lock().unwrap().len() >= 10);
    sinal_no_monitor(&medicao, "-KILL");
    esperar(|| !medicao.leitura().ativa);
    assert_eq!(medicao.leitura().motivo, Some("monitor-sumiu"));

    // 5. Nova autorização depois das falhas: volta a enviar só o jogo.
    let chegadas: Chegadas = Arc::default();
    let medicao = Medicao::iniciar(amb, &alvo, ninguem, Some(ponte(&chegadas))).unwrap();
    thread::sleep(Duration::from_millis(1500));
    let blocos = chegadas.lock().unwrap().clone();
    assert!(blocos.len() >= 50 && seqs_continuas(&blocos));
    so_jogo(&blocos[blocos.len() - 50..]);

    // 6. Fechar a fonte durante o envio: para, avisa e não entrega mais nada.
    jogo.fechar();
    esperar(|| !medicao.leitura().ativa);
    assert_eq!(medicao.leitura().motivo, Some("fonte-sumiu"));
    let total = chegadas.lock().unwrap().len();
    thread::sleep(Duration::from_millis(400));
    assert_eq!(chegadas.lock().unwrap().len(), total);
    esperar(|| no_por_nome(&objetos(amb), "node.name", NOME_CAPTURA).is_none());
    let clientes = |nome: &str| objetos(amb).iter().filter(|o| o["type"] == CLIENTE && props(o)["application.name"] == nome).count();
    assert_eq!(clientes("pw-dump"), 1, "só o pw-dump desta consulta");
    assert_eq!(clientes("pw-cli"), 0, "nenhum monitor ficou aberto");
}
