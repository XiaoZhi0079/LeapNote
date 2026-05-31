use tauri::{
    AppHandle, LogicalSize, Manager, PhysicalPosition, Position, Size, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

const DETACHED_CARD_WIDTH: f64 = 292.0;
const DETACHED_CARD_HEIGHT: f64 = 54.0;

pub fn prepare_native_window(window: &WebviewWindow) {
    let _ = window.set_shadow(false);
    apply_native_rounding(window);
}

pub fn open_or_focus(app: &AppHandle, kind: &str, card_id: &str) -> Result<(), String> {
    open_or_focus_at(app, kind, card_id, None)
}

pub fn open_or_focus_at(
    app: &AppHandle,
    kind: &str,
    card_id: &str,
    position: Option<(i32, i32)>,
) -> Result<(), String> {
    let label = format!("{}-{}", kind, card_id);
    if let Some(window) = app.get_webview_window(&label) {
        if kind == "detached-card" {
            enforce_detached_card_size(&window)?;
            window
                .set_always_on_top(true)
                .map_err(|error| error.to_string())?;
            if let Some((x, y)) = position {
                set_window_physical_position(&window, x, y)?;
            }
            window.show().map_err(|error| error.to_string())?;
        }
        window.set_focus().map_err(|error| error.to_string())?;
        return Ok(());
    }

    create_window(app, kind, card_id, position, true)?;
    Ok(())
}

fn create_window(
    app: &AppHandle,
    kind: &str,
    card_id: &str,
    position: Option<(i32, i32)>,
    visible: bool,
) -> Result<WebviewWindow, String> {
    let label = format!("{}-{}", kind, card_id);
    let title = if kind == "board" { "画板" } else { "卡片" };
    let url = WebviewUrl::App(format!("index.html?window={kind}&cardId={card_id}").into());
    let mut builder = WebviewWindowBuilder::new(app, label, url)
        .title(title)
        .inner_size(
            if kind == "board" {
                800.0
            } else {
                DETACHED_CARD_WIDTH
            },
            if kind == "board" {
                600.0
            } else {
                DETACHED_CARD_HEIGHT
            },
        )
        .resizable(kind == "board")
        .decorations(false)
        .transparent(true);
    if kind == "detached-card" {
        builder = builder.always_on_top(true);
        if let Some(main_window) = app.get_webview_window("main") {
            builder = builder
                .owner(&main_window)
                .map_err(|error| error.to_string())?;
        }
    }
    if !visible {
        builder = builder.visible(false);
    }

    let window = builder.build().map_err(|error| error.to_string())?;
    if kind == "detached-card" {
        enforce_detached_card_size(&window)?;
        if let Some((x, y)) = position {
            set_window_physical_position(&window, x, y)?;
        }
        if visible {
            window.show().map_err(|error| error.to_string())?;
        }
    }
    prepare_native_window(&window);

    Ok(window)
}

pub fn prepare_detached_card(app: &AppHandle, card_id: &str, x: i32, y: i32) -> Result<(), String> {
    let label = format!("detached-card-{card_id}");
    if let Some(window) = app.get_webview_window(&label) {
        enforce_detached_card_size(&window)?;
        window
            .set_always_on_top(true)
            .map_err(|error| error.to_string())?;
        set_window_physical_position(&window, x, y)?;
        window.hide().map_err(|error| error.to_string())?;
        return Ok(());
    }

    create_window(app, "detached-card", card_id, Some((x, y)), false)?;
    Ok(())
}

pub fn show_detached_card_at(app: &AppHandle, card_id: &str, x: i32, y: i32) -> Result<(), String> {
    let label = format!("detached-card-{card_id}");
    if let Some(window) = app.get_webview_window(&label) {
        enforce_detached_card_size(&window)?;
        window
            .set_always_on_top(true)
            .map_err(|error| error.to_string())?;
        set_window_physical_position(&window, x, y)?;
        window.show().map_err(|error| error.to_string())?;
        window.set_focus().map_err(|error| error.to_string())?;
        return Ok(());
    }

    create_window(app, "detached-card", card_id, Some((x, y)), true)?;
    Ok(())
}

pub fn move_detached_card(app: &AppHandle, card_id: &str, x: i32, y: i32) -> Result<(), String> {
    let label = format!("detached-card-{card_id}");
    let window = app
        .get_webview_window(&label)
        .ok_or_else(|| format!("window not found: {label}"))?;
    enforce_detached_card_size(&window)?;
    set_window_physical_position(&window, x, y)
}

pub fn close_detached_card(app: &AppHandle, card_id: &str) -> Result<(), String> {
    let label = format!("detached-card-{card_id}");
    if let Some(window) = app.get_webview_window(&label) {
        window.close().map_err(|error| error.to_string())?;
    }
    Ok(())
}

pub fn hide_detached_card(app: &AppHandle, card_id: &str) -> Result<(), String> {
    let label = format!("detached-card-{card_id}");
    if let Some(window) = app.get_webview_window(&label) {
        window.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

pub fn show_main_window(app: &AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "window not found: main".to_string())?;
    prepare_native_window(&window);
    window.show().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

fn set_window_physical_position(window: &WebviewWindow, x: i32, y: i32) -> Result<(), String> {
    window
        .set_position(Position::Physical(PhysicalPosition::new(x, y)))
        .map_err(|error| error.to_string())
}

fn enforce_detached_card_size(window: &WebviewWindow) -> Result<(), String> {
    let size = Size::Logical(LogicalSize::new(DETACHED_CARD_WIDTH, DETACHED_CARD_HEIGHT));
    window
        .set_resizable(false)
        .map_err(|error| error.to_string())?;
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
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE,
        DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DWM_WINDOW_CORNER_PREFERENCE,
    };

    let Ok(hwnd) = window.hwnd() else {
        return;
    };

    let preference: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_ROUND;
    let border_color: u32 = DWMWA_COLOR_NONE;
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
