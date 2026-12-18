// Na versão final (release) do Windows, evita abrir uma janela extra de terminal.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// Diagnóstico de mídia (1.1e): no Linux só em desenvolvimento (`tauri dev`);
// no Windows só no ZIP de teste (feature `diagnostico-teste`, desligada por
// padrão). Fora disso, nenhum destes módulos é compilado.
#[cfg(any(test, all(dev, target_os = "linux"), all(windows, feature = "diagnostico-teste")))]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
mod diagnostico_midia;
#[cfg(all(target_os = "linux", any(test, dev)))]
mod diagnostico_audio;
#[cfg(all(windows, feature = "diagnostico-teste"))]
mod diagnostico_audio_windows;
#[cfg(all(windows, feature = "diagnostico-teste"))]
use diagnostico_audio_windows as diagnostico_audio;
// As regras do Windows não chamam o Windows: os testes rodam em qualquer sistema.
#[cfg(test)]
#[path = "diagnostico_audio_windows/regras.rs"]
mod regras_audio_windows;

fn main() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());
    #[cfg(any(all(dev, target_os = "linux"), all(windows, feature = "diagnostico-teste")))]
    let builder = diagnostico_midia::instalar(builder);
    // Chamadas de voz no Linux: o WebKitGTK recusa o microfone quando ninguém
    // responde ao pedido (e não mostra pergunta nenhuma). Libera só o microfone,
    // só para a janela principal; câmera, tela e o resto continuam recusados.
    // No Windows a WebView2 pergunta sozinha. Em `tauri dev` no Linux, quem
    // responde é o diagnóstico acima.
    #[cfg(all(target_os = "linux", not(dev)))]
    let builder = builder.on_permission_request(|webview, tipo| {
        use tauri::webview::{PermissionKind, PermissionResponse};
        if webview.label() == "main" && matches!(tipo, PermissionKind::Microphone) {
            PermissionResponse::Allow
        } else {
            PermissionResponse::Deny
        }
    });
    builder
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Morro da Sapazana");
}
