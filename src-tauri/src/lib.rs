mod commands;
mod tray;
mod windows;

use tauri::Manager;

pub fn run() {
    let app = tauri::Builder::default()
        .manage(tray::AppExitState::new())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .setup(|app| {
            tray::setup_tray(app)?;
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
            commands::start_detached_card_native_drag,
            commands::close_card_window,
            commands::hide_card_window,
            commands::open_board_window,
            commands::show_console_window,
            commands::show_current_window,
            commands::set_always_on_top,
            commands::set_current_window_always_on_top,
            commands::close_current_window,
            commands::minimize_current_window,
            commands::start_dragging_current_window,
            commands::confirm_current_window_ready_for_exit
        ])
        .build(tauri::generate_context!())
        .expect("error while building Leapnote");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::ExitRequested { api, .. } = event {
            let should_exit = app_handle
                .try_state::<tray::AppExitState>()
                .map(|exit_state| exit_state.should_exit())
                .unwrap_or(false);

            if !should_exit {
                api.prevent_exit();
            }
        }
    });
}
