// Na versão final (release) do Windows, evita abrir uma janela extra de terminal.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// Diagnóstico de mídia (1.1e.1): só no Linux em desenvolvimento (`tauri dev`).
// Fora disso, o módulo nem é compilado.
#[cfg(any(test, all(dev, target_os = "linux")))]
mod diagnostico_midia;
#[cfg(all(target_os = "linux", any(test, dev)))]
mod diagnostico_audio;

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(all(dev, target_os = "linux"))]
    let builder = diagnostico_midia::instalar(builder);
    builder
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Morro da Sapazana");
}
