use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    App, AppHandle, Manager, Runtime,
};

const TRAY_SHOW_CONSOLE_ID: &str = "show-console";
const TRAY_QUIT_ID: &str = "quit";

pub struct AppExitState {
    should_exit: AtomicBool,
}

impl AppExitState {
    pub fn new() -> Self {
        Self {
            should_exit: AtomicBool::new(false),
        }
    }

    pub fn allow_exit(&self) {
        self.should_exit.store(true, Ordering::SeqCst);
    }

    pub fn should_exit(&self) -> bool {
        self.should_exit.load(Ordering::SeqCst)
    }
}

pub fn setup_tray<R: Runtime>(app: &mut App<R>) -> tauri::Result<()> {
    let show_console =
        MenuItem::with_id(app, TRAY_SHOW_CONSOLE_ID, "打开控制台", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, TRAY_QUIT_ID, "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_console, &quit])?;

    let mut tray_builder = TrayIconBuilder::new()
        .tooltip("NoteHelper")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            TRAY_SHOW_CONSOLE_ID => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            TRAY_QUIT_ID => request_app_exit(app),
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        tray_builder = tray_builder.icon(icon);
    }

    tray_builder.build(app)?;
    Ok(())
}

fn request_app_exit<R: Runtime>(app: &AppHandle<R>) {
    if let Some(exit_state) = app.try_state::<AppExitState>() {
        exit_state.allow_exit();
    }
    app.exit(0);
}
