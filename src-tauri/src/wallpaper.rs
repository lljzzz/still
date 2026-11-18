//! Reads the current desktop wallpaper so widgets can blur it themselves.
//! Windows' own backdrop effects have a fixed blur strength; sampling the
//! wallpaper lets the strength be adjusted per widget.
use serde::Serialize;
use std::{fs, path::PathBuf, time::UNIX_EPOCH};

const MAX_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Clone, Serialize, Default, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperInfo {
    /// False when the desktop uses a solid color.
    pub available: bool,
    /// fill, fit, stretch, center, tile or span.
    pub style: String,
    /// Desktop background color, visible around fit/center wallpapers.
    pub color: String,
    /// Changes whenever the wallpaper image is replaced.
    pub stamp: u64,
}

#[cfg(windows)]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn reg_string(subkey: &str, value: &str) -> Option<String> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
    let (subkey, value) = (wide(subkey), wide(value));
    let mut buf = [0u16; 512];
    let mut size = (buf.len() * 2) as u32;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            value.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr() as _,
            &mut size,
        )
    };
    if status != 0 {
        return None;
    }
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    Some(String::from_utf16_lossy(&buf[..len]))
}

/// The configured wallpaper path. Empty when the desktop is a solid color.
#[cfg(windows)]
fn configured_path() -> Option<PathBuf> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETDESKWALLPAPER};
    let mut buf = [0u16; 1024];
    let ok = unsafe {
        SystemParametersInfoW(SPI_GETDESKWALLPAPER, buf.len() as u32, buf.as_mut_ptr() as _, 0)
    };
    let len = buf.iter().position(|&c| c == 0).unwrap_or(0);
    (ok != 0 && len > 0).then(|| PathBuf::from(String::from_utf16_lossy(&buf[..len])))
}

/// Windows keeps a decoded copy of the active wallpaper, including slideshow
/// and Spotlight images, so it is preferred over the configured path.
#[cfg(windows)]
pub fn source() -> Option<PathBuf> {
    let configured = configured_path()?;
    std::env::var_os("APPDATA")
        .map(|a| PathBuf::from(a).join(r"Microsoft\Windows\Themes\TranscodedWallpaper"))
        .filter(|p| p.is_file())
        .or_else(|| configured.is_file().then_some(configured))
}

#[cfg(windows)]
pub fn info() -> WallpaperInfo {
    use windows_sys::Win32::Graphics::Gdi::{GetSysColor, COLOR_DESKTOP};
    let c = unsafe { GetSysColor(COLOR_DESKTOP) };
    let color = format!("#{:02x}{:02x}{:02x}", c & 0xff, (c >> 8) & 0xff, (c >> 16) & 0xff);
    let style = reg_string(r"Control Panel\Desktop", "WallpaperStyle").unwrap_or_default();
    let tile = reg_string(r"Control Panel\Desktop", "TileWallpaper").as_deref() == Some("1");
    let style = match style.trim() {
        "2" => "stretch",
        "6" => "fit",
        "22" => "span",
        "0" if tile => "tile",
        "0" => "center",
        _ => "fill",
    };
    let source = source();
    let stamp = source
        .as_ref()
        .and_then(|p| fs::metadata(p).ok())
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    WallpaperInfo {
        available: source.is_some(),
        style: style.into(),
        color,
        stamp,
    }
}

#[cfg(not(windows))]
pub fn source() -> Option<PathBuf> {
    None
}
#[cfg(not(windows))]
pub fn info() -> WallpaperInfo {
    WallpaperInfo {
        available: false,
        style: "fill".into(),
        color: "#000000".into(),
        stamp: 0,
    }
}

pub fn read() -> Result<Vec<u8>, String> {
    let path = source().ok_or("The desktop uses a solid color")?;
    let size = fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > MAX_BYTES {
        return Err("The wallpaper image is too large to blur".into());
    }
    fs::read(path).map_err(|e| e.to_string())
}
