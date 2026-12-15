// Na versão final (release) do Windows, evita abrir uma janela extra de terminal.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Morro da Sapazana");
}
