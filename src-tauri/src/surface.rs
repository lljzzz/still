use crate::model::Widget;

#[cfg(windows)]
pub fn apply(window: &tauri::WebviewWindow, widget: &Widget) -> Result<(), String> {
    let win = window.clone();
    let skin = widget.clone();
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    window
        .run_on_main_thread(move || {
            let _ = tx.send(apply_inner(&win, &skin));
        })
        .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())?
}

#[cfg(windows)]
unsafe extern "system" fn frameless_proc(
    hwnd: windows_sys::Win32::Foundation::HWND,
    msg: u32,
    wp: usize,
    lp: isize,
    _id: usize,
    _data: usize,
) -> isize {
    use windows_sys::Win32::UI::{
        Shell::DefSubclassProc,
        WindowsAndMessaging::{
            GWL_STYLE, STYLESTRUCT, WINDOWPOS, WM_NCACTIVATE, WM_NCPAINT, WM_STYLECHANGING,
            WM_WINDOWPOSCHANGING, WS_CAPTION, WS_THICKFRAME,
        },
    };
    if msg == WM_WINDOWPOSCHANGING {
        crate::desktop::adjust(hwnd, lp as *mut WINDOWPOS);
    }
    if msg == WM_STYLECHANGING && wp as i32 == GWL_STYLE && lp != 0 {
        (*(lp as *mut STYLESTRUCT)).styleNew &= !(WS_CAPTION | WS_THICKFRAME);
    }
    if msg == WM_NCPAINT {
        return 0;
    }
    // Keep Tao's focus bookkeeping, but forbid the default classic-frame paint.
    if msg == WM_NCACTIVATE {
        return DefSubclassProc(hwnd, msg, wp, -1);
    }
    DefSubclassProc(hwnd, msg, wp, lp)
}

#[cfg(windows)]
fn apply_inner(window: &tauri::WebviewWindow, widget: &Widget) -> Result<(), String> {
    use std::ffi::c_void;
    use windows_sys::Win32::{
        Graphics::Dwm::DwmSetWindowAttribute,
        System::LibraryLoader::{GetModuleHandleA, GetProcAddress},
        UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_STYLE, SWP_FRAMECHANGED,
            SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_CAPTION, WS_THICKFRAME,
        },
    };
    #[repr(C)]
    struct Accent {
        state: u32,
        flags: u32,
        color: u32,
        animation: u32,
    }
    #[repr(C)]
    struct Data {
        attribute: u32,
        data: *mut c_void,
        size: usize,
    }
    type SetComposition = unsafe extern "system" fn(*mut c_void, *mut Data) -> i32;
    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as *mut c_void;
    // Use transparent acrylic directly. The old BLURBEHIND effect is opaque on
    // modern Windows 11, and the DWM system material ignores custom tint alpha.
    unsafe {
        if windows_sys::Win32::UI::Shell::SetWindowSubclass(hwnd, Some(frameless_proc), 1, 0) == 0 {
            return Err("Could not initialize frameless widget".into());
        }
        // Tao retains caption styles for its non-client sizing workaround.
        // An explicit region exposes that frame. Our pointer handles provide
        // resizing, so these widget windows do not need a native sizing frame.
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        let frameless = style & !((WS_CAPTION | WS_THICKFRAME) as isize);
        if style != frameless {
            SetWindowLongPtrW(hwnd, GWL_STYLE, frameless);
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
        let module = GetModuleHandleA(b"user32.dll\0".as_ptr());
        let proc = GetProcAddress(module, b"SetWindowCompositionAttribute\0".as_ptr())
            .ok_or("Window composition is unavailable")?;
        let set: SetComposition = std::mem::transmute(proc);
        let disabled: u32 = 1;
        let _ = DwmSetWindowAttribute(hwnd, 38, &disabled as *const _ as _, 4);
        let border: u32 = 0xfffffffe;
        let _ = DwmSetWindowAttribute(hwnd, 34, &border as *const _ as _, 4);
        // Wallpaper blur is drawn by the widget itself, so only acrylic needs DWM.
        let mut accent = Accent {
            state: if widget.appearance.blur_mode == "acrylic" { 4 } else { 0 },
            flags: 0,
            color: 0x01191d18,
            animation: 0,
        };
        let mut data = Data {
            attribute: 19,
            data: &mut accent as *mut _ as _,
            size: std::mem::size_of::<Accent>(),
        };
        if set(hwnd, &mut data) == 0 {
            return Err("Windows could not apply the background effect".into());
        }
        crate::desktop::set_on_desktop(hwnd as _, !widget.always_on_top);
    }
    clip(window, widget)
}

#[cfg(windows)]
pub fn clip(window: &tauri::WebviewWindow, widget: &Widget) -> Result<(), String> {
    use windows_sys::Win32::Graphics::Gdi::{CreateRoundRectRgn, DeleteObject, SetWindowRgn};
    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as _;
    unsafe {
        let size = window.inner_size().map_err(|e| e.to_string())?;
        let scale = window.scale_factor().map_err(|e| e.to_string())?;
        let radius = (widget.appearance.radius * scale * 2.0).round() as i32;
        let region = CreateRoundRectRgn(
            0,
            0,
            size.width as i32 + 1,
            size.height as i32 + 1,
            radius,
            radius,
        );
        if region.is_null() {
            return Err("Could not create widget outline".into());
        }
        if SetWindowRgn(hwnd, region, 1) == 0 {
            DeleteObject(region);
            return Err("Could not apply widget outline".into());
        }
    }
    Ok(())
}
#[cfg(not(windows))]
pub fn clip(_window: &tauri::WebviewWindow, _widget: &Widget) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn apply(_window: &tauri::WebviewWindow, widget: &Widget) -> Result<(), String> {
    if widget.appearance.blur_mode == "acrylic" {
        Err("Acrylic blur is available on Windows".into())
    } else {
        Ok(())
    }
}
