//! Diagnóstico de mídia (1.1e.1): resposta aos pedidos de permissão de mídia
//! do WebKitGTK. Só existe no Linux em desenvolvimento (`tauri dev`). Em
//! qualquer compilação empacotada (inclusive `tauri build --debug`, que liga o
//! `custom-protocol`), este módulo não é compilado e o WebKitGTK continua
//! recusando tudo sozinho.
//!
//! No ZIP de teste do Windows (1.1e.3, feature `diagnostico-teste`) só a
//! conferência de janela e origem é usada, pelos comandos do medidor de
//! áudio. O tratador de permissões não é instalado: a WebView2 decide
//! sozinha, como antes.
//!
//! Regras:
//! - só a janela e a WebView `main`, com a origem de desenvolvimento exata;
//! - a origem vem dos eventos de carregamento que o WebKit entrega ao Rust,
//!   nunca de algo declarado pelo frontend;
//! - cada autorização vale para um único recurso, uma única vez e por pouco
//!   tempo. Qualquer pedido de mídia a consome, mesmo quando é recusado;
//! - pedidos combinados, desconhecidos ou de outro tipo são recusados;
//! - nada é registrado além do tipo do pedido e da decisão.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

/// 1.1e.4a · Recebe cada bloco de áudio liberado para a trilha da Live.
/// Devolve `false` quando o destino fechou.
pub type Envio = Box<dyn FnMut(Vec<u8>) -> bool + Send>;

/// Bloco da ponte para a WebView, em little-endian: sequência (u64), hora da
/// chegada ao Rust em ms desde 1970 (f64) e amostras f32 estéreo intercaladas
/// a 48 kHz.
pub fn quadro(seq: u64, amostras_f32le: &[u8]) -> Vec<u8> {
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0.0, |d| d.as_secs_f64() * 1000.0);
    let mut q = Vec::with_capacity(16 + amostras_f32le.len());
    q.extend_from_slice(&seq.to_le_bytes());
    q.extend_from_slice(&ms.to_le_bytes());
    q.extend_from_slice(amostras_f32le);
    q
}

pub const JANELA: &str = "main";
/// Em desenvolvimento, o Vite. No ZIP de teste do Windows, os arquivos
/// embutidos servidos pela WebView2.
#[cfg(any(dev, test))]
pub const ORIGEM: &str = "http://127.0.0.1:1420";
#[cfg(not(any(dev, test)))]
pub const ORIGEM: &str = "http://tauri.localhost";
pub const VALIDADE: Duration = Duration::from_secs(30);
const MAX_EVENTOS: usize = 16;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Recurso {
    Microfone,
    Camera,
    Tela,
}

impl Recurso {
    pub fn do_texto(texto: &str) -> Option<Self> {
        match texto {
            "microfone" => Some(Self::Microfone),
            "camera" => Some(Self::Camera),
            "tela" => Some(Self::Tela),
            _ => None,
        }
    }

    pub fn texto(self) -> &'static str {
        match self {
            Self::Microfone => "microfone",
            Self::Camera => "camera",
            Self::Tela => "tela",
        }
    }
}

/// O que o WebKitGTK pediu, já traduzido. `Outro` cobre tudo que não é
/// microfone, câmera ou tela (localização, notificações, tipos desconhecidos).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Pedido {
    Midia(Recurso),
    Outro,
}

impl Pedido {
    pub fn texto(self) -> &'static str {
        match self {
            Self::Midia(recurso) => recurso.texto(),
            Self::Outro => "outro",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Motivo {
    Permitido,
    NaoMidia,
    JanelaInvalida,
    OrigemInvalida,
    SemAutorizacao,
    Expirada,
    TipoDiferente,
}

impl Motivo {
    pub fn texto(self) -> &'static str {
        match self {
            Self::Permitido => "permitido",
            Self::NaoMidia => "nao-midia",
            Self::JanelaInvalida => "janela-invalida",
            Self::OrigemInvalida => "origem-invalida",
            Self::SemAutorizacao => "sem-autorizacao",
            Self::Expirada => "expirada",
            Self::TipoDiferente => "tipo-diferente",
        }
    }
}

/// De onde veio a chamada: rótulos da janela e da WebView (dados do Tauri) e
/// a origem do último carregamento visto pelo Rust.
pub struct Contexto<'a> {
    pub janela: &'a str,
    pub webview: &'a str,
    pub origem: Option<&'a str>,
}

impl Contexto<'_> {
    fn problema(&self) -> Option<Motivo> {
        if self.janela != JANELA || self.webview != JANELA {
            Some(Motivo::JanelaInvalida)
        } else if self.origem != Some(ORIGEM) {
            Some(Motivo::OrigemInvalida)
        } else {
            None
        }
    }
}

struct Autorizacao {
    tentativa: u64,
    recurso: Recurso,
    expira: Instant,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Evento {
    /// Tentativa que estava pendente quando o pedido chegou (None: nenhuma).
    pub tentativa: Option<u64>,
    pub pedido: Pedido,
    pub motivo: Motivo,
}

#[derive(Default)]
pub struct Politica {
    pendente: Option<Autorizacao>,
    ultima_tentativa: u64,
    /// Origem do último carregamento da WebView `main`.
    origem_main: Option<String>,
    eventos: VecDeque<Evento>,
}

impl Politica {
    /// A WebView `main` começou ou terminou um carregamento (inclusive recarga
    /// e navegação). Qualquer autorização pendente deixa de valer.
    pub fn carregamento(&mut self, webview: &str, origem: Option<String>) {
        if webview != JANELA {
            return;
        }
        self.pendente = None;
        self.origem_main = origem;
    }

    pub fn origem_main(&self) -> Option<&str> {
        self.origem_main.as_deref()
    }

    /// O botão "Permitir uma vez" do diagnóstico. Substitui (invalida)
    /// qualquer autorização anterior.
    pub fn autorizar(&mut self, contexto: &Contexto, recurso: Recurso, agora: Instant) -> Result<u64, Motivo> {
        self.pendente = None;
        if let Some(problema) = contexto.problema() {
            return Err(problema);
        }
        self.ultima_tentativa += 1;
        self.pendente = Some(Autorizacao {
            tentativa: self.ultima_tentativa,
            recurso,
            expira: agora + VALIDADE,
        });
        Ok(self.ultima_tentativa)
    }

    /// Um pedido do WebKitGTK. Devolve true só para o recurso autorizado, na
    /// janela e origem certas, dentro do prazo. A autorização é consumida em
    /// qualquer caso.
    pub fn decidir(&mut self, contexto: &Contexto, pedido: Pedido, agora: Instant) -> bool {
        let pendente = self.pendente.take();
        let motivo = match (pedido, &pendente, contexto.problema()) {
            (Pedido::Outro, _, _) => Motivo::NaoMidia,
            (_, _, Some(problema)) => problema,
            (_, None, None) => Motivo::SemAutorizacao,
            (_, Some(autorizacao), None) if agora >= autorizacao.expira => Motivo::Expirada,
            (Pedido::Midia(recurso), Some(autorizacao), None) if recurso != autorizacao.recurso => Motivo::TipoDiferente,
            (Pedido::Midia(_), Some(_), None) => Motivo::Permitido,
        };
        if self.eventos.len() == MAX_EVENTOS {
            self.eventos.pop_front();
        }
        self.eventos.push_back(Evento {
            tentativa: pendente.as_ref().map(|a| a.tentativa),
            pedido,
            motivo,
        });
        motivo == Motivo::Permitido
    }

    /// Fim da tentativa (captura respondeu, falhou ou foi cancelada).
    /// Invalida a autorização se ainda estiver pendente e devolve o que
    /// chegou ao Rust: os pedidos desta tentativa e os que chegaram sem
    /// nenhuma autorização. Os demais são descartados.
    pub fn encerrar(&mut self, tentativa: u64) -> Vec<Evento> {
        if self.pendente.as_ref().is_some_and(|a| a.tentativa == tentativa) {
            self.pendente = None;
        }
        let eventos = std::mem::take(&mut self.eventos);
        eventos
            .into_iter()
            .filter(|e| e.tentativa.is_none() || e.tentativa == Some(tentativa))
            .collect()
    }
}

// ── Ligação com o Tauri ─────────────────────────────────────────────────────

#[cfg(any(all(dev, target_os = "linux"), all(windows, feature = "diagnostico-teste")))]
mod tauri_glue {
    use super::{Contexto, Politica};
    #[cfg(target_os = "linux")]
    use super::{Pedido, Recurso};
    use std::sync::Mutex;
    #[cfg(target_os = "linux")]
    use std::time::Instant;
    use tauri::webview::PageLoadPayload;
    #[cfg(target_os = "linux")]
    use tauri::webview::{PermissionKind, PermissionResponse};
    use tauri::{Builder, Manager, Runtime, Webview, Wry};

    pub struct Estado(Mutex<Politica>);

    #[cfg(target_os = "linux")]
    fn traduzir(tipo: PermissionKind) -> Pedido {
        match tipo {
            PermissionKind::Microphone => Pedido::Midia(Recurso::Microfone),
            PermissionKind::Camera => Pedido::Midia(Recurso::Camera),
            // No wry 0.58.2 (WebKitGTK com a feature v2_40), a tela é
            // reconhecida por exclusão: pedido de mídia que não é de áudio nem
            // de vídeo. Ver o roteiro da 1.1e.1.
            PermissionKind::DisplayCapture => Pedido::Midia(Recurso::Tela),
            _ => Pedido::Outro,
        }
    }

    fn com_politica<R: Runtime, T>(webview: &Webview<R>, f: impl FnOnce(&mut Politica, &Contexto) -> T) -> T {
        let estado = webview.state::<Estado>();
        // Um pânico anterior com o cadeado preso não deve liberar nada: o
        // estado é recriado vazio (sem autorização).
        let mut politica = estado.0.lock().unwrap_or_else(|envenenado| {
            let mut guarda = envenenado.into_inner();
            *guarda = Politica::default();
            guarda
        });
        let janela = webview.window().label().to_owned();
        let origem = politica.origem_main().map(str::to_owned);
        let contexto = Contexto {
            janela: &janela,
            webview: webview.label(),
            origem: origem.as_deref(),
        };
        f(&mut politica, &contexto)
    }

    /// Mesma janela e origem exigidas pelo tratador de permissões.
    pub fn contexto_valido<R: Runtime>(webview: &Webview<R>) -> bool {
        com_politica(webview, |_, contexto| contexto.problema().is_none())
    }

    #[cfg(target_os = "linux")]
    #[tauri::command]
    fn diagnostico_autorizar(webview: Webview, recurso: String) -> Result<u64, String> {
        let recurso = Recurso::do_texto(&recurso).ok_or_else(|| "recurso-invalido".to_owned())?;
        com_politica(&webview, |politica, contexto| {
            politica
                .autorizar(contexto, recurso, Instant::now())
                .map_err(|motivo| motivo.texto().to_owned())
        })
    }

    #[cfg(target_os = "linux")]
    #[tauri::command]
    fn diagnostico_encerrar(webview: Webview, tentativa: u64) -> Vec<(String, String, bool)> {
        com_politica(&webview, |politica, _| {
            politica
                .encerrar(tentativa)
                .into_iter()
                .map(|e| (e.pedido.texto().to_owned(), e.motivo.texto().to_owned(), e.tentativa.is_some()))
                .collect()
        })
    }

    pub fn instalar(builder: Builder<Wry>) -> Builder<Wry> {
        use crate::diagnostico_audio::comandos as audio;
        let builder = builder
            .manage(Estado(Mutex::new(Politica::default())))
            .manage(audio::Estado::default())
            .on_page_load(|webview, carga: &PageLoadPayload<'_>| {
                audio::parar_tudo(webview);
                let origem = carga.url().origin().ascii_serialization();
                let estado = webview.state::<Estado>();
                let mut politica = estado.0.lock().unwrap_or_else(|e| e.into_inner());
                politica.carregamento(webview.label(), Some(origem));
            });
        #[cfg(windows)]
        return builder.invoke_handler(tauri::generate_handler![
            audio::audio_live_listar,
            audio::audio_live_iniciar,
            audio::audio_live_transmitir,
            audio::audio_live_estado,
            audio::audio_live_parar
        ]);
        #[cfg(target_os = "linux")]
        builder
            .on_permission_request(|webview, tipo| {
                let pedido = traduzir(tipo);
                let permitir = com_politica(&webview, |politica, contexto| politica.decidir(contexto, pedido, Instant::now()));
                if permitir {
                    PermissionResponse::Allow
                } else {
                    PermissionResponse::Deny
                }
            })
            .invoke_handler(tauri::generate_handler![
                diagnostico_autorizar,
                diagnostico_encerrar,
                audio::audio_live_listar,
                audio::audio_live_iniciar,
                audio::audio_live_transmitir,
                audio::audio_live_estado,
                audio::audio_live_parar
            ])
    }
}

#[cfg(any(all(dev, target_os = "linux"), all(windows, feature = "diagnostico-teste")))]
pub use tauri_glue::{contexto_valido, instalar};

// ── Testes da política (simulados, sem WebView) ─────────────────────────────

#[cfg(test)]
mod testes {
    use super::*;

    fn certo() -> Contexto<'static> {
        Contexto { janela: JANELA, webview: JANELA, origem: Some(ORIGEM) }
    }

    fn politica() -> Politica {
        let mut p = Politica::default();
        p.carregamento(JANELA, Some(ORIGEM.to_owned()));
        p
    }

    const MIC: Pedido = Pedido::Midia(Recurso::Microfone);
    const CAM: Pedido = Pedido::Midia(Recurso::Camera);
    const TELA: Pedido = Pedido::Midia(Recurso::Tela);

    #[test]
    fn quadro_da_ponte() {
        let q = quadro(7, &0.5f32.to_le_bytes());
        assert_eq!(q.len(), 20);
        assert_eq!(u64::from_le_bytes(q[..8].try_into().unwrap()), 7);
        assert!(f64::from_le_bytes(q[8..16].try_into().unwrap()) > 1.6e12);
        assert_eq!(f32::from_le_bytes(q[16..].try_into().unwrap()), 0.5);
    }

    #[test]
    fn sem_autorizacao_recusa() {
        let mut p = politica();
        let agora = Instant::now();
        for pedido in [MIC, CAM, TELA, Pedido::Outro] {
            assert!(!p.decidir(&certo(), pedido, agora));
        }
        let eventos = p.encerrar(99);
        assert_eq!(eventos.len(), 4);
        assert!(eventos.iter().all(|e| e.tentativa.is_none()));
        assert_eq!(eventos[0].motivo, Motivo::SemAutorizacao);
        assert_eq!(eventos[3].motivo, Motivo::NaoMidia);
    }

    #[test]
    fn permite_so_o_recurso_autorizado_uma_unica_vez() {
        let agora = Instant::now();
        for (recurso, pedido) in [(Recurso::Microfone, MIC), (Recurso::Camera, CAM), (Recurso::Tela, TELA)] {
            let mut p = politica();
            let t = p.autorizar(&certo(), recurso, agora).unwrap();
            assert!(p.decidir(&certo(), pedido, agora));
            // Repetição: a mesma autorização não vale de novo.
            assert!(!p.decidir(&certo(), pedido, agora));
            let eventos = p.encerrar(t);
            assert_eq!(eventos[0], Evento { tentativa: Some(t), pedido, motivo: Motivo::Permitido });
            assert_eq!(eventos[1].motivo, Motivo::SemAutorizacao);
        }
    }

    #[test]
    fn tipo_incorreto_recusa_e_consome() {
        let agora = Instant::now();
        let mut p = politica();
        p.autorizar(&certo(), Recurso::Microfone, agora).unwrap();
        assert!(!p.decidir(&certo(), CAM, agora));
        assert!(!p.decidir(&certo(), MIC, agora), "consumida pelo pedido errado");

        p.autorizar(&certo(), Recurso::Tela, agora).unwrap();
        assert!(!p.decidir(&certo(), Pedido::Outro, agora));
        assert!(!p.decidir(&certo(), TELA, agora));
    }

    #[test]
    fn pedido_combinado_nunca_passa() {
        // O wry pergunta microfone e depois câmera; basta um "não" para
        // recusar tudo. Com uma só autorização, o segundo é sempre recusado.
        let agora = Instant::now();
        let mut p = politica();
        p.autorizar(&certo(), Recurso::Microfone, agora).unwrap();
        let microfone = p.decidir(&certo(), MIC, agora);
        let camera = p.decidir(&certo(), CAM, agora);
        assert!(microfone && !camera);
    }

    #[test]
    fn janela_e_origem_invalidas() {
        let agora = Instant::now();
        let outra_janela = Contexto { janela: "outra", webview: JANELA, origem: Some(ORIGEM) };
        let outra_webview = Contexto { janela: JANELA, webview: "filha", origem: Some(ORIGEM) };
        let outra_origem = Contexto { janela: JANELA, webview: JANELA, origem: Some("http://127.0.0.1:1421") };
        let localhost = Contexto { janela: JANELA, webview: JANELA, origem: Some("http://localhost:1420") };
        let sem_origem = Contexto { janela: JANELA, webview: JANELA, origem: None };

        let mut p = politica();
        assert_eq!(p.autorizar(&outra_janela, Recurso::Microfone, agora), Err(Motivo::JanelaInvalida));
        assert_eq!(p.autorizar(&outra_webview, Recurso::Microfone, agora), Err(Motivo::JanelaInvalida));
        for contexto in [&outra_origem, &localhost, &sem_origem] {
            assert_eq!(p.autorizar(contexto, Recurso::Microfone, agora), Err(Motivo::OrigemInvalida));
        }

        // Autorizada na janela certa, pedida por outra: recusa e consome.
        let t = p.autorizar(&certo(), Recurso::Microfone, agora).unwrap();
        assert!(!p.decidir(&outra_janela, MIC, agora));
        assert!(!p.decidir(&certo(), MIC, agora));
        assert_eq!(p.encerrar(t)[0].motivo, Motivo::JanelaInvalida);

        p.autorizar(&certo(), Recurso::Camera, agora).unwrap();
        assert!(!p.decidir(&outra_origem, CAM, agora));
    }

    #[test]
    fn expira() {
        let agora = Instant::now();
        let mut p = politica();
        let t = p.autorizar(&certo(), Recurso::Tela, agora).unwrap();
        assert!(!p.decidir(&certo(), TELA, agora + VALIDADE));
        assert_eq!(p.encerrar(t)[0].motivo, Motivo::Expirada);

        p.autorizar(&certo(), Recurso::Tela, agora).unwrap();
        assert!(p.decidir(&certo(), TELA, agora + VALIDADE - Duration::from_millis(1)));
    }

    #[test]
    fn cancelar_invalida() {
        let agora = Instant::now();
        let mut p = politica();
        let t = p.autorizar(&certo(), Recurso::Camera, agora).unwrap();
        assert!(p.encerrar(t).is_empty(), "nada chegou ao Rust");
        assert!(!p.decidir(&certo(), CAM, agora));
    }

    #[test]
    fn encerrar_outra_tentativa_nao_libera_nem_invalida_a_atual() {
        let agora = Instant::now();
        let mut p = politica();
        let antiga = p.autorizar(&certo(), Recurso::Camera, agora).unwrap();
        let nova = p.autorizar(&certo(), Recurso::Camera, agora).unwrap();
        assert_ne!(antiga, nova);
        p.encerrar(antiga);
        assert!(p.decidir(&certo(), CAM, agora));
    }

    #[test]
    fn nova_autorizacao_substitui_a_anterior() {
        let agora = Instant::now();
        let mut p = politica();
        p.autorizar(&certo(), Recurso::Microfone, agora).unwrap();
        p.autorizar(&certo(), Recurso::Camera, agora).unwrap();
        assert!(!p.decidir(&certo(), MIC, agora));
    }

    #[test]
    fn navegar_ou_recarregar_invalida_e_troca_a_origem() {
        let agora = Instant::now();
        let mut p = politica();
        p.autorizar(&certo(), Recurso::Microfone, agora).unwrap();
        p.carregamento(JANELA, Some(ORIGEM.to_owned()));
        assert!(!p.decidir(&certo(), MIC, agora), "recarga invalida");

        // Carregamento de outra WebView não muda nada.
        p.autorizar(&certo(), Recurso::Microfone, agora).unwrap();
        p.carregamento("outra", Some("https://exemplo.invalid".to_owned()));
        assert_eq!(p.origem_main(), Some(ORIGEM));
        assert!(p.decidir(&certo(), MIC, agora));

        p.carregamento(JANELA, Some("https://exemplo.invalid".to_owned()));
        assert_eq!(p.origem_main(), Some("https://exemplo.invalid"));
    }

    #[test]
    fn eventos_limitados_e_sem_vazamento_entre_tentativas() {
        let agora = Instant::now();
        let mut p = politica();
        for _ in 0..40 {
            p.decidir(&certo(), MIC, agora);
        }
        let t = p.autorizar(&certo(), Recurso::Camera, agora).unwrap();
        let eventos = p.encerrar(t);
        assert_eq!(eventos.len(), MAX_EVENTOS);
        assert!(p.encerrar(t).is_empty(), "eventos entregues uma vez só");

        // Evento de uma tentativa antiga não aparece na nova.
        let a = p.autorizar(&certo(), Recurso::Camera, agora).unwrap();
        p.decidir(&certo(), CAM, agora);
        let b = p.autorizar(&certo(), Recurso::Camera, agora).unwrap();
        assert!(p.encerrar(b).is_empty());
        assert_ne!(a, b);
    }

    #[test]
    fn recurso_do_texto_so_aceita_os_tres() {
        assert_eq!(Recurso::do_texto("microfone"), Some(Recurso::Microfone));
        assert_eq!(Recurso::do_texto("camera"), Some(Recurso::Camera));
        assert_eq!(Recurso::do_texto("tela"), Some(Recurso::Tela));
        for invalido in ["", "Microfone", "audio", "tela ", "geolocalizacao"] {
            assert_eq!(Recurso::do_texto(invalido), None);
        }
    }
}
