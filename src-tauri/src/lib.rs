mod commands;
mod tray;
mod windows;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                windows::prepare_native_window(&window);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_card_window,
            commands::open_card_window_at,
            commands::prepare_card_window,
            commands::show_card_window_at,
            commands::move_card_window,
            commands::close_card_window,
            commands::hide_card_window,
            commands::open_board_window,
            commands::set_always_on_top,
            commands::set_current_window_always_on_top,
            commands::close_current_window,
            commands::minimize_current_window,
            commands::start_dragging_current_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running NoteHelper");
}
