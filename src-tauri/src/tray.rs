use std::{
    collections::HashSet,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Duration,
};

use tauri::{
    Emitter,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    App, AppHandle, Manager, Runtime,
};

const TRAY_SHOW_CONSOLE_ID: &str = "show-console";
const TRAY_QUIT_ID: &str = "quit";
pub const APP_BEFORE_EXIT_EVENT: &str = "notehelper:app-before-exit";
const EXIT_FLUSH_TIMEOUT_MS: u64 = 1500;

pub struct AppExitState {
    should_exit: AtomicBool,
    pending_windows: Mutex<HashSet<String>>,
}

impl AppExitState {
    pub fn new() -> Self {
        Self {
            should_exit: AtomicBool::new(false),
            pending_windows: Mutex::new(HashSet::new()),
        }
    }

    pub fn allow_exit(&self) {
        if let Ok(mut pending_windows) = self.pending_windows.lock() {
            pending_windows.clear();
        }
        self.should_exit.store(true, Ordering::SeqCst);
    }

    pub fn should_exit(&self) -> bool {
        self.should_exit.load(Ordering::SeqCst)
    }

    pub fn begin_exit(&self, window_labels: Vec<String>) {
        if let Ok(mut pending_windows) = self.pending_windows.lock() {
            pending_windows.clear();
            pending_windows.extend(window_labels);
            self.should_exit
                .store(pending_windows.is_empty(), Ordering::SeqCst);
        }
    }

    pub fn mark_window_ready(&self, label: &str) -> bool {
        if let Ok(mut pending_windows) = self.pending_windows.lock() {
            pending_windows.remove(label);
            if pending_windows.is_empty() {
                self.should_exit.store(true, Ordering::SeqCst);
            }
        }
        self.should_exit()
    }

    #[cfg(test)]
    pub fn pending_window_count(&self) -> usize {
        self.pending_windows
            .lock()
            .map(|pending_windows| pending_windows.len())
            .unwrap_or(0)
    }
}

pub fn setup_tray<R: Runtime>(app: &mut App<R>) -> tauri::Result<()> {
    let show_console =
        MenuItem::with_id(app, TRAY_SHOW_CONSOLE_ID, "打开控制台", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, TRAY_QUIT_ID, "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_console, &quit])?;

    let mut tray_builder = TrayIconBuilder::new()
        .tooltip("Leapnote")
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
    let window_labels: Vec<String> = app.webview_windows().keys().cloned().collect();
    if let Some(exit_state) = app.try_state::<AppExitState>() {
        exit_state.begin_exit(window_labels.clone());
        if exit_state.should_exit() {
            app.exit(0);
            return;
        }
    }

    for label in &window_labels {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.emit(APP_BEFORE_EXIT_EVENT, ());
        }
    }

    let app_for_timeout = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(EXIT_FLUSH_TIMEOUT_MS));
        if let Some(exit_state) = app_for_timeout.try_state::<AppExitState>() {
            if !exit_state.should_exit() {
                exit_state.allow_exit();
                app_for_timeout.exit(0);
            }
        }
    });
}

pub fn confirm_window_ready_for_exit<R: Runtime>(app: &AppHandle<R>, label: &str) {
    if let Some(exit_state) = app.try_state::<AppExitState>() {
        if exit_state.mark_window_ready(label) {
            app.exit(0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::AppExitState;

    #[test]
    fn tracks_pending_windows_until_each_window_confirms_exit_flush() {
        let state = AppExitState::new();

        state.begin_exit(vec!["main".to_string(), "board-card_1".to_string()]);

        assert!(!state.should_exit());
        assert_eq!(state.pending_window_count(), 2);

        assert!(!state.mark_window_ready("main"));
        assert!(!state.should_exit());
        assert_eq!(state.pending_window_count(), 1);

        assert!(state.mark_window_ready("board-card_1"));
        assert!(state.should_exit());
        assert_eq!(state.pending_window_count(), 0);
    }
}
