//! Per-OS window layer tweaks. "Desktop layer" means above the wallpaper and desktop
//! icons but below every normal app window.

use tauri::WebviewWindow;

#[cfg(target_os = "macos")]
mod imp {
    use objc2_app_kit::{NSFloatingWindowLevel, NSWindow, NSWindowCollectionBehavior};
    use tauri::WebviewWindow;

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowLevelForKey(key: i32) -> i32;
    }
    const K_CG_DESKTOP_ICON_WINDOW_LEVEL_KEY: i32 = 18;

    fn with_ns_window(window: &WebviewWindow, f: impl FnOnce(&NSWindow) + Send + 'static) {
        let Ok(ptr) = window.ns_window() else { return };
        // Raw pointers aren't Send; pass the address and rebuild it on the main thread.
        let addr = ptr as usize;
        let _ = window.run_on_main_thread(move || {
            // SAFETY: the address comes from Tauri's live NSWindow for this window, and
            // we are on the main thread as AppKit requires.
            let ns_window = unsafe { &*(addr as *const NSWindow) };
            f(ns_window);
        });
    }

    pub fn set_desktop_layer(window: &WebviewWindow) {
        with_ns_window(window, |w| {
            let level = unsafe { CGWindowLevelForKey(K_CG_DESKTOP_ICON_WINDOW_LEVEL_KEY) } + 1;
            w.setLevel(level as isize);
            w.setCollectionBehavior(
                NSWindowCollectionBehavior::CanJoinAllSpaces
                    | NSWindowCollectionBehavior::Stationary
                    | NSWindowCollectionBehavior::IgnoresCycle,
            );
        });
    }

    pub fn raise(window: &WebviewWindow) {
        with_ns_window(window, |w| {
            w.setLevel(NSFloatingWindowLevel);
        });
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use tauri::WebviewWindow;

    pub fn set_desktop_layer(window: &WebviewWindow) {
        let _ = window.set_always_on_top(false);
        let _ = window.set_always_on_bottom(true);
    }

    pub fn raise(window: &WebviewWindow) {
        let _ = window.set_always_on_bottom(false);
        let _ = window.set_always_on_top(true);
    }
}

pub fn set_desktop_layer(window: &WebviewWindow) {
    imp::set_desktop_layer(window);
}

pub fn raise(window: &WebviewWindow) {
    imp::raise(window);
}
