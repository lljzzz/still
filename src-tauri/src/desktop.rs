//! The desktop layer for widgets that aren't "always on top".
//!
//! Those widgets live at the bottom of the window stack, so apps cover them
//! and clicking one doesn't pull it over your windows. "Show desktop" (Win+D
//! or the corner of the taskbar) works by lifting the desktop itself above
//! every window, which would cover them too. So Still watches which window is
//! in front: when the desktop has really been lifted, the widgets go up with
//! it, and as soon as you switch back to an app they drop to the bottom again.
//! Just clicking the desktop doesn't count, so widgets never jump over your
//! windows. Rainmeter's "on desktop" skins behave the same way.

#[cfg(windows)]
mod imp {
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    };
    use std::time::Duration;
    use windows_sys::Win32::{
        Foundation::HWND,
        Graphics::Dwm::DwmGetWindowAttribute,
        UI::{
            Accessibility::{SetWinEventHook, HWINEVENTHOOK},
            WindowsAndMessaging::{
                GetClassNameW, GetTopWindow, GetWindow,
                IsWindowVisible, SetWindowPos, EVENT_SYSTEM_FOREGROUND, GW_HWNDNEXT,
                HWND_BOTTOM, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE,
                SWP_NOZORDER, WINDOWPOS, WINEVENT_OUTOFCONTEXT,
            },
        },
    };

    /// Window handles of widgets on the desktop layer.
    static WIDGETS: Mutex<Vec<isize>> = Mutex::new(Vec::new());
    /// True while Show desktop has lifted the desktop (and the widgets with it).
    static RAISED: AtomicBool = AtomicBool::new(false);

    fn is_widget(hwnd: HWND) -> bool {
        WIDGETS.lock().unwrap().contains(&(hwnd as isize))
    }

    fn place(hwnd: HWND, raised: bool) {
        let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER;
        unsafe {
            if raised {
                // Show desktop puts the desktop above ordinary windows, so only
                // the always-on-top layer is above it.
                SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags);
            } else {
                SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, flags);
                SetWindowPos(hwnd, HWND_BOTTOM, 0, 0, 0, 0, flags);
            }
        }
    }

    /// Puts a widget on (or takes it off) the desktop layer.
    pub fn set_on_desktop(hwnd: HWND, on: bool) {
        {
            let mut list = WIDGETS.lock().unwrap();
            list.retain(|&h| h != hwnd as isize);
            if on {
                list.push(hwnd as isize);
            }
        }
        if on {
            place(hwnd, RAISED.load(Ordering::SeqCst));
        }
    }

    pub fn forget(hwnd: HWND) {
        WIDGETS.lock().unwrap().retain(|&h| h != hwnd as isize);
    }

    /// Called for WM_WINDOWPOSCHANGING: keeps desktop widgets at the bottom,
    /// e.g. when clicking one would otherwise bring it to the front.
    pub unsafe fn adjust(hwnd: HWND, pos: *mut WINDOWPOS) {
        if pos.is_null() || !is_widget(hwnd) || RAISED.load(Ordering::SeqCst) {
            return;
        }
        if (*pos).flags & SWP_NOZORDER == 0 {
            (*pos).hwndInsertAfter = HWND_BOTTOM;
        }
    }

    fn class_of(hwnd: HWND) -> String {
        let mut buf = [0u16; 64];
        let len = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
        String::from_utf16_lossy(&buf[..len.max(0) as usize])
    }

    /// Shell surfaces that can take the focus while the desktop is shown.
    const SHELL: [&str; 7] = [
        "Shell_TrayWnd",
        "Shell_SecondaryTrayWnd",
        "Windows.UI.Core.CoreWindow",
        "ForegroundStaging",
        "NotifyIconOverflowWindow",
        "TopLevelWindowForOverflowXamlIsland",
        "XamlExplorerHostIslandWindow",
    ];

    fn is_desktop(class: &str) -> bool {
        class == "Progman" || class == "WorkerW"
    }

    /// Whether the desktop is above our widgets in the window order, which
    /// only happens when Show desktop has lifted it over everything.
    fn desktop_covers_widgets() -> bool {
        unsafe {
            let mut h = GetTopWindow(std::ptr::null_mut());
            while !h.is_null() {
                if is_widget(h) {
                    return false;
                }
                if IsWindowVisible(h) != 0 && is_desktop(&class_of(h)) {
                    let mut cloaked = 0u32;
                    DwmGetWindowAttribute(h, 14, &mut cloaked as *mut _ as _, 4);
                    if cloaked == 0 {
                        return true;
                    }
                }
                h = GetWindow(h, GW_HWNDNEXT);
            }
            false
        }
    }

    fn set_raised(raised: bool) {
        if RAISED.swap(raised, Ordering::SeqCst) == raised {
            return;
        }
        let list: Vec<isize> = WIDGETS.lock().unwrap().clone();
        for h in list {
            place(h as HWND, raised);
        }
    }

    unsafe extern "system" fn on_foreground(
        _hook: HWINEVENTHOOK,
        _event: u32,
        hwnd: HWND,
        _object: i32,
        _child: i32,
        _thread: u32,
        _time: u32,
    ) {
        let class = class_of(hwnd);
        // Clicking a widget, the taskbar, Start or the tray doesn't change
        // anything; picking an app from them does.
        if is_widget(hwnd) || SHELL.contains(&class.as_str()) {
            return;
        }
        if !is_desktop(&class) {
            // Any app coming to the front ends Show desktop.
            set_raised(false);
            return;
        }
        // The desktop got the focus. Explorer lifts it just after that, so look
        // a moment later; a plain click on the desktop leaves it at the bottom.
        std::thread::spawn(|| {
            for wait in [80, 250, 500] {
                std::thread::sleep(Duration::from_millis(wait));
                if desktop_covers_widgets() {
                    set_raised(true);
                    return;
                }
            }
        });
    }

    /// Starts watching the foreground window. Call once, on the main thread.
    pub fn install() {
        unsafe {
            SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                std::ptr::null_mut(),
                Some(on_foreground),
                0,
                0,
                WINEVENT_OUTOFCONTEXT,
            );
        }
    }
}

#[cfg(windows)]
pub use imp::*;

#[cfg(not(windows))]
pub fn install() {}
