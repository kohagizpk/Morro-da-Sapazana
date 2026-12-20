// Na versão final (release) do Windows, evita abrir uma janela extra de terminal.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// Diagnóstico de mídia (1.1e). O tratador de permissões dele só existe no
// Linux em desenvolvimento (`tauri dev`) e no ZIP de teste do Windows; o resto
// do módulo (blocos da ponte de áudio) também serve à Live do app (2.5b).
#[allow(dead_code)]
mod diagnostico_midia;
// 2.5b · Som da Live no Linux: captura só o aplicativo escolhido pelo PipeWire.
#[cfg(target_os = "linux")]
mod diagnostico_audio;
// 2.5b · No Windows, a captura por processo do WASAPI: só entra o som do
// aplicativo escolhido (nunca o do Sapazana, onde tocam as vozes da chamada).
#[cfg(windows)]
mod diagnostico_audio_windows;
#[cfg(windows)]
use diagnostico_audio_windows as diagnostico_audio;
// Live no Linux: captura de tela própria (o WebKit não entrega quadros).
#[cfg(target_os = "linux")]
#[cfg_attr(dev, allow(dead_code))]
mod tela_linux;
// As regras do Windows não chamam o Windows: os testes rodam em qualquer sistema.
#[cfg(test)]
#[path = "diagnostico_audio_windows/regras.rs"]
mod regras_audio_windows;

/// A janela principal mostrando a interface empacotada do app, nunca uma
/// página de fora. Só ela usa microfone, câmera, tela e o som da Live.
#[cfg_attr(not(any(windows, all(target_os = "linux", not(dev)))), allow(dead_code))]
fn janela_do_app<R: tauri::Runtime>(webview: &tauri::Webview<R>) -> bool {
    webview.label() == "main"
        && webview.window().label() == "main"
        && webview.url().is_ok_and(|u| {
            (u.scheme() == "tauri" && u.host_str() == Some("localhost")) || u.host_str() == Some("tauri.localhost")
        })
}

fn main() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // 2.7: "Abrir no Spotify/YouTube/SoundCloud" no navegador do sistema
        // (só esses endereços, pela capacidade "main").
        .plugin(tauri_plugin_opener::init());
    #[cfg(any(all(dev, target_os = "linux"), all(windows, feature = "diagnostico-teste")))]
    let builder = diagnostico_midia::instalar(builder);
    // Som da Live (2.5b): a lista de aplicativos e a captura de um deles; a
    // captura para ao recarregar ou navegar. No ZIP de teste do Windows, quem
    // registra isso é o diagnóstico acima.
    #[cfg(any(all(target_os = "linux", not(dev)), all(windows, not(feature = "diagnostico-teste"))))]
    let builder = {
        use diagnostico_audio::comandos as som;
        builder
            .manage(som::Estado::default())
            .on_page_load(|webview, _| {
                som::parar_tudo(webview);
                #[cfg(target_os = "linux")]
                tela_linux::parar_tudo(webview);
            })
            .invoke_handler(tauri::generate_handler![
                som::audio_live_listar,
                som::audio_live_transmitir,
                som::audio_live_parar,
                #[cfg(target_os = "linux")]
                tela_linux::tela_iniciar,
                #[cfg(target_os = "linux")]
                tela_linux::tela_parar
            ])
    };
    #[cfg(all(target_os = "linux", not(dev)))]
    let builder = builder.manage(tela_linux::Estado::default());
    // No Linux o WebKitGTK recusa microfone, câmera e tela quando ninguém
    // responde ao pedido (e não mostra pergunta nenhuma). Libera os três só
    // para a janela principal do app; o seletor de tela do sistema (portal)
    // continua perguntando o que compartilhar. No Windows a WebView2 pergunta
    // sozinha. Em `tauri dev` no Linux, quem responde é o diagnóstico acima.
    #[cfg(all(target_os = "linux", not(dev)))]
    let builder = builder.on_permission_request(|webview, tipo| {
        use tauri::webview::{PermissionKind, PermissionResponse};
        let midia = matches!(tipo, PermissionKind::Microphone | PermissionKind::Camera | PermissionKind::DisplayCapture);
        if midia && janela_do_app(&webview) {
            PermissionResponse::Allow
        } else {
            PermissionResponse::Deny
        }
    });
    builder
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Morro da Sapazana");
}
