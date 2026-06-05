use serde::Serialize;
use std::{
    thread,
    time::{Duration, Instant},
};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Position, Size, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder,
};

const DETACHED_CARD_WIDTH: f64 = 292.0;
const DETACHED_CARD_HEIGHT: f64 = 54.0;
const DETACHED_CARD_DRAG_MOVE_EVENT: &str = "leapnote:detached-card-drag-move";
const DETACHED_CARD_DROP_EVENT: &str = "leapnote:detached-card-drop";
const DETACHED_CARD_NATIVE_DRAG_FRAME_MS: u64 = 8;
const DETACHED_CARD_DRAG_EVENT_INTERVAL_MS: u64 = 48;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DetachedCardDragPayload {
    card_id: String,
    screen_x: i32,
    screen_y: i32,
    left: i32,
    top: i32,
    width: i32,
    height: i32,
}

pub fn prepare_native_window(window: &WebviewWindow) {
    let _ = window.set_shadow(false);
    apply_native_rounding(window);
}

fn should_build_window_hidden(kind: &str, visible: bool) -> bool {
    kind == "detached-card" || kind == "board" || !visible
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
    let build_hidden = should_build_window_hidden(kind, visible);
    if build_hidden {
        builder = builder.visible(false);
    }

    let window = builder.build().map_err(|error| error.to_string())?;
    if kind == "detached-card" {
        enforce_detached_card_size(&window)?;
        if let Some((x, y)) = position {
            set_window_physical_position(&window, x, y)?;
        }
        prepare_native_window(&window);
        if visible {
            window.show().map_err(|error| error.to_string())?;
            window.set_focus().map_err(|error| error.to_string())?;
        }
    } else {
        prepare_native_window(&window);
    }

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

pub fn start_detached_card_native_drag(
    app: AppHandle,
    card_id: String,
    pointer_offset_x: i32,
    pointer_offset_y: i32,
    width: i32,
    height: i32,
    restore_always_on_top: bool,
) -> Result<(), String> {
    let label = format!("detached-card-{card_id}");
    let window = app
        .get_webview_window(&label)
        .ok_or_else(|| format!("window not found: {label}"))?;
    enforce_detached_card_size(&window)?;
    window
        .set_always_on_top(true)
        .map_err(|error| error.to_string())?;
    if let Some((cursor_x, cursor_y)) = read_cursor_position() {
        set_window_physical_position(
            &window,
            cursor_x - pointer_offset_x,
            cursor_y - pointer_offset_y,
        )?;
    }
    window.show().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())?;
    let native_window_handle = get_native_window_handle(&window)?;

    thread::spawn(move || {
        let mut last_position: Option<(i32, i32)> = None;
        let mut last_emitted_at =
            Instant::now() - Duration::from_millis(DETACHED_CARD_DRAG_EVENT_INTERVAL_MS);
        loop {
            let Some((cursor_x, cursor_y)) = read_cursor_position() else {
                thread::sleep(Duration::from_millis(DETACHED_CARD_NATIVE_DRAG_FRAME_MS));
                continue;
            };
            let left = cursor_x - pointer_offset_x;
            let top = cursor_y - pointer_offset_y;
            if last_position != Some((left, top)) {
                let _ = move_window_physical_position_fast(native_window_handle, left, top);
                let now = Instant::now();
                if now.duration_since(last_emitted_at)
                    >= Duration::from_millis(DETACHED_CARD_DRAG_EVENT_INTERVAL_MS)
                {
                    let payload = DetachedCardDragPayload {
                        card_id: card_id.clone(),
                        screen_x: cursor_x,
                        screen_y: cursor_y,
                        left,
                        top,
                        width,
                        height,
                    };
                    let _ = app.emit_to("main", DETACHED_CARD_DRAG_MOVE_EVENT, payload);
                    last_emitted_at = now;
                }
                last_position = Some((left, top));
            }

            if !is_left_mouse_button_down() {
                let payload = DetachedCardDragPayload {
                    card_id: card_id.clone(),
                    screen_x: cursor_x,
                    screen_y: cursor_y,
                    left,
                    top,
                    width,
                    height,
                };
                let _ = app.emit_to("main", DETACHED_CARD_DROP_EVENT, payload);
                let _ = set_native_always_on_top(native_window_handle, restore_always_on_top);
                break;
            }

            thread::sleep(Duration::from_millis(DETACHED_CARD_NATIVE_DRAG_FRAME_MS));
        }
    });

    Ok(())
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

#[cfg(target_os = "windows")]
type NativeWindowHandle = isize;

#[cfg(not(target_os = "windows"))]
type NativeWindowHandle = ();

#[cfg(target_os = "windows")]
fn get_native_window_handle(window: &WebviewWindow) -> Result<NativeWindowHandle, String> {
    let hwnd = window.hwnd().map_err(|error| error.to_string())?;
    Ok(hwnd.0 as isize)
}

#[cfg(not(target_os = "windows"))]
fn get_native_window_handle(_window: &WebviewWindow) -> Result<NativeWindowHandle, String> {
    Err("native detached-card drag is only supported on Windows".to_string())
}

#[cfg(target_os = "windows")]
fn hwnd_from_native_handle(handle: NativeWindowHandle) -> windows::Win32::Foundation::HWND {
    windows::Win32::Foundation::HWND(handle as *mut std::ffi::c_void)
}

#[cfg(target_os = "windows")]
fn move_window_physical_position_fast(
    handle: NativeWindowHandle,
    x: i32,
    y: i32,
) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER,
    };

    let hwnd = hwnd_from_native_handle(handle);
    unsafe {
        SetWindowPos(
            hwnd,
            None,
            x,
            y,
            0,
            0,
            SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
        )
    }
    .map_err(|error| error.to_string())
}

#[cfg(not(target_os = "windows"))]
fn move_window_physical_position_fast(
    _handle: NativeWindowHandle,
    _x: i32,
    _y: i32,
) -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "windows")]
fn set_native_always_on_top(handle: NativeWindowHandle, enabled: bool) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };

    let hwnd = hwnd_from_native_handle(handle);
    let insert_after = if enabled {
        Some(HWND_TOPMOST)
    } else {
        Some(HWND_NOTOPMOST)
    };
    unsafe {
        SetWindowPos(
            hwnd,
            insert_after,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        )
    }
    .map_err(|error| error.to_string())
}

#[cfg(not(target_os = "windows"))]
fn set_native_always_on_top(_handle: NativeWindowHandle, _enabled: bool) -> Result<(), String> {
    Ok(())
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

#[cfg(target_os = "windows")]
fn read_cursor_position() -> Option<(i32, i32)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

    let mut point = POINT::default();
    unsafe { GetCursorPos(&mut point).ok().map(|_| (point.x, point.y)) }
}

#[cfg(not(target_os = "windows"))]
fn read_cursor_position() -> Option<(i32, i32)> {
    None
}

#[cfg(target_os = "windows")]
fn is_left_mouse_button_down() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};

    unsafe { (GetAsyncKeyState(VK_LBUTTON.0 as i32) & 0x8000u16 as i16) != 0 }
}

#[cfg(not(target_os = "windows"))]
fn is_left_mouse_button_down() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::should_build_window_hidden;

    #[test]
    fn board_windows_are_created_hidden_until_the_frontend_is_ready() {
        assert!(should_build_window_hidden("board", true));
    }

    #[test]
    fn main_like_visible_windows_can_be_created_visible() {
        assert!(!should_build_window_hidden("console", true));
    }

    #[test]
    fn detached_card_windows_are_created_hidden_for_drag_preparation() {
        assert!(should_build_window_hidden("detached-card", true));
    }
}
