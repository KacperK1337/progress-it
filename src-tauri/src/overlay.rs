//! The single transparent window that covers the primary monitor.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow};

use crate::hit_test::{Geometry, HitState};
use crate::platform;

/// Logical screen size the UI is designed for. Smaller and bigger screens zoom the whole UI
/// (see `ui_scale`), so it takes up about the same share of the screen everywhere.
const DESIGN_SIZE: (f64, f64) = (2400.0, 1350.0);
/// How far the UI may shrink. Below this, text gets too small to read.
const MIN_UI_SCALE: f64 = 0.7;
/// How far the UI may grow on big screens.
const MAX_UI_SCALE: f64 = 1.2;

/// Rectangle in CSS pixels, relative to the overlay window.
#[derive(Serialize, Clone, Copy, Debug)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Last seen primary monitor setup, used to notice resolution or scale changes.
#[derive(Default)]
pub struct DisplayState(Mutex<Option<DisplaySignature>>);

#[derive(Clone, Copy, PartialEq, Debug)]
struct DisplaySignature {
    pos: (i32, i32),
    size: (u32, u32),
    scale: u64,
    work: (i32, i32, u32, u32),
}

fn signature(m: &Monitor) -> DisplaySignature {
    let w = m.work_area();
    DisplaySignature {
        pos: (m.position().x, m.position().y),
        size: (m.size().width, m.size().height),
        scale: m.scale_factor().to_bits(),
        work: (w.position.x, w.position.y, w.size.width, w.size.height),
    }
}

/// Zoom for the whole UI on a screen of `w` x `h` logical pixels: 1 at `DESIGN_SIZE`,
/// following the side that fits worse, kept between `MIN_UI_SCALE` and `MAX_UI_SCALE`.
/// Rounded to whole percents, so tiny resolution differences don't change it.
pub fn ui_scale(w: f64, h: f64) -> f64 {
    let fit = (w / DESIGN_SIZE.0).min(h / DESIGN_SIZE.1);
    if !fit.is_finite() {
        return 1.0;
    }
    (fit.clamp(MIN_UI_SCALE, MAX_UI_SCALE) * 100.0).round() / 100.0
}

/// UI zoom for monitor `m`, from its size in logical pixels.
fn monitor_ui_scale(m: &Monitor) -> f64 {
    let os = m.scale_factor();
    let size = m.size();
    ui_scale(size.width as f64 / os, size.height as f64 / os)
}

/// Physical pixels per CSS pixel on `m`: the OS scale factor times the UI zoom.
/// The OS factor handles pixel density; the zoom handles screen size.
fn css_scale(m: &Monitor) -> f64 {
    m.scale_factor() * monitor_ui_scale(m)
}

/// Zooms the webview so the UI fits the primary monitor. CSS pixels then match `css_scale`.
pub fn apply_zoom(window: &WebviewWindow) {
    let Ok(Some(monitor)) = window.primary_monitor() else {
        return;
    };
    let _ = window.set_zoom(monitor_ui_scale(&monitor));
}

/// Places the window over the whole primary monitor and puts it on the desktop layer.
pub fn init(window: &WebviewWindow) {
    let _ = window.set_ignore_cursor_events(true);
    fit_to_primary(window);
    platform::set_desktop_layer(window);
}

fn fit_to_primary(window: &WebviewWindow) {
    let Ok(Some(monitor)) = window.primary_monitor() else {
        eprintln!("progress-it: no primary monitor found");
        return;
    };
    let pos = *monitor.position();
    let size = *monitor.size();
    // Size first: macOS keeps the bottom-left corner fixed when resizing, so resizing
    // after positioning would push the top of the window off screen.
    let _ = window.set_size(PhysicalSize::new(size.width, size.height));
    let _ = window.set_position(PhysicalPosition::new(pos.x, pos.y));
    apply_zoom(window);

    let app = window.app_handle();
    app.state::<HitState>().set_geometry(Geometry {
        x: pos.x as f64,
        y: pos.y as f64,
        scale: css_scale(&monitor),
    });
    *app.state::<DisplayState>().0.lock().unwrap() = Some(signature(&monitor));
}

/// Called from the hit-test thread every few seconds.
pub fn refit_if_display_changed(app: &AppHandle, window: &WebviewWindow) {
    let Ok(Some(monitor)) = window.primary_monitor() else {
        return;
    };
    let now = signature(&monitor);
    let changed = *app.state::<DisplayState>().0.lock().unwrap() != Some(now);
    if changed {
        fit_to_primary(window);
        let _ = window.emit("display-changed", ());
    }
}

/// Usable part of the primary monitor (no menu bar, Dock or taskbar), in overlay coordinates.
pub fn work_area(window: &WebviewWindow) -> Option<Rect> {
    let monitor = window.primary_monitor().ok()??;
    let scale = css_scale(&monitor);
    let origin = monitor.position();
    let work = monitor.work_area();
    Some(Rect {
        x: (work.position.x - origin.x) as f64 / scale,
        y: (work.position.y - origin.y) as f64 / scale,
        w: work.size.width as f64 / scale,
        h: work.size.height as f64 / scale,
    })
}

/// How long bars stay above other apps when the desktop can't be shown.
const REVEAL_FOR: Duration = Duration::from_secs(5);

static MODAL_OPEN: AtomicBool = AtomicBool::new(false);

/// Brings the bars into view: shows the desktop where the OS allows it, otherwise lifts the
/// bars above all apps for a few seconds. Clicks still go through to the apps everywhere
/// except on the bars.
///
/// Not used right now: hours bars add progress every minute, so revealing on each one would
/// be far too much. Kept for the planned notification tooltip (issue #6).
#[allow(dead_code)]
pub fn reveal(window: &WebviewWindow) {
    if platform::show_desktop() {
        return;
    }
    platform::raise(window);
    let window = window.clone();
    thread::spawn(move || {
        thread::sleep(REVEAL_FOR);
        // An open modal keeps the window raised; closing it lowers the window again.
        if !MODAL_OPEN.load(Ordering::Relaxed) {
            platform::set_desktop_layer(&window);
        }
    });
}

/// While the new-task modal is open the window must take keyboard input and sit above
/// other apps. When it closes, the window goes back to the desktop layer.
pub fn set_modal_mode(window: &WebviewWindow, open: bool) {
    MODAL_OPEN.store(open, Ordering::Relaxed);
    if open {
        platform::raise(window);
        let _ = window.set_focus();
    } else {
        platform::set_desktop_layer(window);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ui_scale_is_one_at_the_design_size() {
        assert_eq!(ui_scale(2400.0, 1350.0), 1.0);
    }

    #[test]
    fn ui_scale_follows_the_side_that_fits_worse() {
        // 16:10 laptop: the width is the tighter side.
        assert_eq!(ui_scale(2160.0, 1400.0), 0.9);
        // Wide screen: the height is the tighter side.
        assert_eq!(ui_scale(3200.0, 1485.0), 1.1);
    }

    #[test]
    fn ui_scale_on_common_screens() {
        // 24" monitor at "looks like 2048x1152".
        assert_eq!(ui_scale(2048.0, 1152.0), 0.85);
        assert_eq!(ui_scale(1920.0, 1080.0), 0.8);
    }

    #[test]
    fn ui_scale_stays_within_limits() {
        assert_eq!(ui_scale(1280.0, 720.0), MIN_UI_SCALE);
        assert_eq!(ui_scale(3840.0, 2160.0), MAX_UI_SCALE);
    }

    #[test]
    fn ui_scale_handles_odd_sizes() {
        assert_eq!(ui_scale(0.0, 0.0), MIN_UI_SCALE);
        assert_eq!(ui_scale(f64::NAN, f64::NAN), 1.0);
    }
}
