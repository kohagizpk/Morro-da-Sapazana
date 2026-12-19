// Live no Linux: captura de tela pelo portal do sistema + PipeWire, sem passar
// pelo WebKit (que abre a captura mas não entrega nenhum quadro no wlroots).
// Cada quadro vai para a interface como JPEG reduzido, e lá vira vídeo de canvas.
use ashpd::desktop::screencast::{CursorMode, Screencast, SelectSourcesOptions, SourceType};
use ashpd::desktop::{PersistMode, Session};
use pipewire as pw;
use pw::{properties::properties, spa};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::Manager;

const LARGURA_MAXIMA: usize = 1280;
const INTERVALO: Duration = Duration::from_millis(50); // 20 quadros por segundo

#[derive(Default)]
pub struct Estado(Mutex<Option<Ativa>>);

struct Ativa {
    parar: pw::channel::Sender<()>,
    sessao: Session<Screencast>,
}

fn encerrar(estado: &Estado) {
    let Some(ativa) = estado.0.lock().unwrap().take() else { return };
    let _ = ativa.parar.send(());
    // Fecha a sessão do portal: some o aviso "compartilhando a tela" do sistema.
    tauri::async_runtime::spawn(async move {
        let _ = ativa.sessao.close().await;
    });
}

pub fn parar_tudo<R: tauri::Runtime>(webview: &tauri::Webview<R>) {
    encerrar(&webview.state::<Estado>());
}

#[tauri::command]
pub async fn tela_parar<R: tauri::Runtime>(webview: tauri::Webview<R>) {
    parar_tudo(&webview);
}

/// Abre o seletor do sistema e começa a mandar quadros JPEG pelo canal.
#[tauri::command]
pub async fn tela_iniciar<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    monitor: bool,
    canal: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    if !crate::janela_do_app(&webview) {
        return Err("janela-nao-permitida".into());
    }
    parar_tudo(&webview);
    let erro = |e: ashpd::Error| e.to_string();
    let proxy = Screencast::new().await.map_err(erro)?;
    let sessao = proxy.create_session(Default::default()).await.map_err(erro)?;
    let tipos = if monitor { SourceType::MONITOR | SourceType::WINDOW } else { SourceType::WINDOW | SourceType::MONITOR };
    proxy
        .select_sources(
            &sessao,
            SelectSourcesOptions::default()
                .set_cursor_mode(CursorMode::EMBEDDED)
                .set_sources(tipos)
                .set_multiple(false)
                .set_persist_mode(PersistMode::DoNot),
        )
        .await
        .map_err(erro)?;
    let resposta = proxy.start(&sessao, None, Default::default()).await.map_err(erro)?.response().map_err(erro)?;
    let no = resposta.streams().first().ok_or("sem-fluxo")?.pipe_wire_node_id();
    let fd = proxy.open_pipe_wire_remote(&sessao, Default::default()).await.map_err(erro)?;

    let (parar, recebe) = pw::channel::channel::<()>();
    let estado = webview.state::<Estado>();
    *estado.0.lock().unwrap() = Some(Ativa { parar, sessao });
    std::thread::spawn(move || {
        if let Err(e) = ler_quadros(no, fd, recebe, canal) {
            eprintln!("tela_linux: {e}");
        }
    });
    Ok(())
}

struct Dados {
    formato: spa::param::video::VideoInfoRaw,
    ultimo: Instant,
    canal: Channel<InvokeResponseBody>,
    saida: Vec<u8>,
    jpeg: Vec<u8>,
}

fn ler_quadros(
    no: u32,
    fd: std::os::fd::OwnedFd,
    recebe: pw::channel::Receiver<()>,
    canal: Channel<InvokeResponseBody>,
) -> Result<(), pw::Error> {
    pw::init();
    let laco = pw::main_loop::MainLoopRc::new(None)?;
    let contexto = pw::context::ContextRc::new(&laco, None)?;
    let core = contexto.connect_fd_rc(fd, None)?;
    let fim = laco.clone();
    let _parada = recebe.attach(laco.loop_(), move |()| fim.quit());

    let fluxo = pw::stream::StreamBox::new(
        &core,
        "sapazana-tela",
        properties! {
            *pw::keys::MEDIA_TYPE => "Video",
            *pw::keys::MEDIA_CATEGORY => "Capture",
            *pw::keys::MEDIA_ROLE => "Screen",
        },
    )?;
    let dados = Dados { formato: Default::default(), ultimo: Instant::now() - INTERVALO, canal, saida: Vec::new(), jpeg: Vec::new() };
    let _ouvinte = fluxo
        .add_local_listener_with_user_data(dados)
        .param_changed(|_, d, id, param| {
            let Some(param) = param else { return };
            if id == pw::spa::param::ParamType::Format.as_raw() {
                let _ = d.formato.parse(param);
            }
        })
        .process(|fluxo, d| {
            let Some(mut buffer) = fluxo.dequeue_buffer() else { return };
            if d.ultimo.elapsed() < INTERVALO {
                return;
            }
            let (l, a) = (d.formato.size().width as usize, d.formato.size().height as usize);
            let Some(bloco) = buffer.datas_mut().first_mut() else { return };
            let passo = bloco.chunk().stride() as usize;
            let Some(origem) = bloco.data() else { return };
            if l == 0 || a == 0 || passo < l * 4 || origem.len() < passo * a {
                return;
            }
            // BGRx/BGRA: azul primeiro. RGBx/RGBA: vermelho primeiro.
            let azul_primeiro = matches!(
                d.formato.format(),
                spa::param::video::VideoFormat::BGRx | spa::param::video::VideoFormat::BGRA
            );
            let (nl, na) = if l > LARGURA_MAXIMA { (LARGURA_MAXIMA, a * LARGURA_MAXIMA / l) } else { (l, a) };
            let (nl, na) = (nl & !1, na & !1); // o JPEG gosta de tamanho par
            d.saida.clear();
            d.saida.reserve(nl * na * 3);
            for y in 0..na {
                let linha = &origem[(y * a / na) * passo..];
                for x in 0..nl {
                    let p = &linha[(x * l / nl) * 4..][..3];
                    if azul_primeiro {
                        d.saida.extend_from_slice(&[p[2], p[1], p[0]]);
                    } else {
                        d.saida.extend_from_slice(p);
                    }
                }
            }
            d.jpeg.clear();
            let codificador = jpeg_encoder::Encoder::new(&mut d.jpeg, 70);
            if codificador.encode(&d.saida, nl as u16, na as u16, jpeg_encoder::ColorType::Rgb).is_err() {
                return;
            }
            d.ultimo = Instant::now();
            let _ = d.canal.send(InvokeResponseBody::Raw(d.jpeg.clone()));
        })
        .register()?;

    let formatos = pw::spa::pod::object!(
        pw::spa::utils::SpaTypes::ObjectParamFormat,
        pw::spa::param::ParamType::EnumFormat,
        pw::spa::pod::property!(pw::spa::param::format::FormatProperties::MediaType, Id, pw::spa::param::format::MediaType::Video),
        pw::spa::pod::property!(pw::spa::param::format::FormatProperties::MediaSubtype, Id, pw::spa::param::format::MediaSubtype::Raw),
        pw::spa::pod::property!(
            pw::spa::param::format::FormatProperties::VideoFormat,
            Choice,
            Enum,
            Id,
            spa::param::video::VideoFormat::BGRx,
            spa::param::video::VideoFormat::BGRx,
            spa::param::video::VideoFormat::BGRA,
            spa::param::video::VideoFormat::RGBx,
            spa::param::video::VideoFormat::RGBA,
        ),
    );
    let bytes = spa::pod::serialize::PodSerializer::serialize(std::io::Cursor::new(Vec::new()), &spa::pod::Value::Object(formatos))
        .map_err(|_| pw::Error::CreationFailed)?
        .0
        .into_inner();
    let mut params = [spa::pod::Pod::from_bytes(&bytes).ok_or(pw::Error::CreationFailed)?];
    fluxo.connect(
        spa::utils::Direction::Input,
        Some(no),
        pw::stream::StreamFlags::AUTOCONNECT | pw::stream::StreamFlags::MAP_BUFFERS,
        &mut params,
    )?;
    laco.run();
    Ok(())
}
