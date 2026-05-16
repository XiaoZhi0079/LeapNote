use tauri::{AppHandle, LogicalSize, Manager, Size, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const DETACHED_CARD_WIDTH: f64 = 292.0;
const DETACHED_CARD_HEIGHT: f64 = 54.0;

pub fn prepare_native_window(window: &WebviewWindow) {
    let _ = window.set_shadow(false);
    apply_native_rounding(window);
}

pub fn open_or_focus(app: &AppHandle, kind: &str, card_id: &str) -> Result<(), String> {
    let label = format!("{}-{}", kind, card_id);
    if let Some(window) = app.get_webview_window(&label) {
        if kind == "detached-card" {
            enforce_detached_card_size(&window)?;
        }
        window.set_focus().map_err(|error| error.to_string())?;
        return Ok(());
    }

    let title = if kind == "board" { "画板" } else { "卡片" };
    let url = WebviewUrl::App(format!("index.html?window={kind}&cardId={card_id}").into());
    let window = WebviewWindowBuilder::new(app, label, url)
        .title(title)
        .inner_size(if kind == "board" { 800.0 } else { DETACHED_CARD_WIDTH }, if kind == "board" { 600.0 } else { DETACHED_CARD_HEIGHT })
        .resizable(kind == "board")
        .decorations(false)
        .transparent(true)
        .build()
        .map_err(|error| error.to_string())?;
    if kind == "detached-card" {
        enforce_detached_card_size(&window)?;
    }
    prepare_native_window(&window);

    Ok(())
}

fn enforce_detached_card_size(window: &WebviewWindow) -> Result<(), String> {
    let size = Size::Logical(LogicalSize::new(DETACHED_CARD_WIDTH, DETACHED_CARD_HEIGHT));
    window.set_resizable(false).map_err(|error| error.to_string())?;
    window.set_size(size).map_err(|error| error.to_string())
}

pub fn set_always_on_top(app: &AppHandle, label: &str, enabled: bool) -> Result<(), String> {
    let window = app
        .get_webview_window(label)
        .ok_or_else(|| format!("window not found: {label}"))?;
    window
        .set_always_on_top(enabled)
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "windows")]
fn apply_native_rounding(window: &WebviewWindow) {
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
        DWM_WINDOW_CORNER_PREFERENCE,
    };

    let Ok(hwnd) = window.hwnd() else {
        return;
    };

    let preference: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_ROUND;
    let border_color: u32 = 0x00f3f4ee;
    let _ = unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &preference as *const _ as *const _,
            std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
        )
    };
    let _ = unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR,
            &border_color as *const _ as *const _,
            std::mem::size_of::<u32>() as u32,
        )
    };
}

#[cfg(not(target_os = "windows"))]
fn apply_native_rounding(_window: &WebviewWindow) {}
