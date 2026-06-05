use crate::{tray, windows};

#[tauri::command]
pub async fn open_card_window(app: tauri::AppHandle, card_id: String) -> Result<(), String> {
    windows::open_or_focus(&app, "detached-card", &card_id)
}

#[tauri::command]
pub async fn open_card_window_at(
    app: tauri::AppHandle,
    card_id: String,
    x: i32,
    y: i32,
) -> Result<(), String> {
    windows::open_or_focus_at(&app, "detached-card", &card_id, Some((x, y)))
}

#[tauri::command]
pub async fn prepare_card_window(
    app: tauri::AppHandle,
    card_id: String,
    x: i32,
    y: i32,
) -> Result<(), String> {
    windows::prepare_detached_card(&app, &card_id, x, y)
}

#[tauri::command]
pub async fn show_card_window_at(
    app: tauri::AppHandle,
    card_id: String,
    x: i32,
    y: i32,
) -> Result<(), String> {
    windows::show_detached_card_at(&app, &card_id, x, y)
}

#[tauri::command]
pub async fn move_card_window(
    app: tauri::AppHandle,
    card_id: String,
    x: i32,
    y: i32,
) -> Result<(), String> {
    windows::move_detached_card(&app, &card_id, x, y)
}

#[tauri::command]
pub async fn start_detached_card_native_drag(
    app: tauri::AppHandle,
    card_id: String,
    pointer_offset_x: i32,
    pointer_offset_y: i32,
    width: i32,
    height: i32,
    restore_always_on_top: bool,
) -> Result<(), String> {
    windows::start_detached_card_native_drag(
        app,
        card_id,
        pointer_offset_x,
        pointer_offset_y,
        width,
        height,
        restore_always_on_top,
    )
}

#[tauri::command]
pub async fn close_card_window(app: tauri::AppHandle, card_id: String) -> Result<(), String> {
    windows::close_detached_card(&app, &card_id)
}

#[tauri::command]
pub async fn hide_card_window(app: tauri::AppHandle, card_id: String) -> Result<(), String> {
    windows::hide_detached_card(&app, &card_id)
}

#[tauri::command]
pub async fn open_board_window(app: tauri::AppHandle, card_id: String) -> Result<(), String> {
    windows::open_or_focus(&app, "board", &card_id)
}

#[tauri::command]
pub async fn show_console_window(app: tauri::AppHandle) -> Result<(), String> {
    windows::show_main_window(&app)
}

#[tauri::command]
pub async fn show_current_window(window: tauri::WebviewWindow) -> Result<(), String> {
    windows::prepare_native_window(&window);
    window.show().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn set_always_on_top(
    app: tauri::AppHandle,
    label: String,
    enabled: bool,
) -> Result<(), String> {
    windows::set_always_on_top(&app, &label, enabled)
}

#[tauri::command]
pub async fn set_current_window_always_on_top(
    window: tauri::WebviewWindow,
    enabled: bool,
) -> Result<(), String> {
    window
        .set_always_on_top(enabled)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn close_current_window(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        return window.hide().map_err(|error| error.to_string());
    }

    window.close().map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn minimize_current_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn start_dragging_current_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn confirm_current_window_ready_for_exit(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    tray::confirm_window_ready_for_exit(&app, window.label());
    Ok(())
}
