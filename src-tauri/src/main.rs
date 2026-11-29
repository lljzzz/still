#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod audio;
mod media;
mod desktop;
mod model;
mod surface;
mod updates;
mod wallpaper;
use model::*;
use serde::Serialize;
use std::{
    collections::{hash_map::DefaultHasher, HashMap, VecDeque},
    fs,
    hash::{Hash, Hasher},
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use sysinfo::{DiskRefreshKind, Disks, Networks, System};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Listener, Manager, State, WebviewUrl, WebviewWindowBuilder,
};
struct Engine {
    config: Mutex<Config>,
    dirty: Mutex<bool>,
    updates: tauri::async_runtime::Mutex<()>,
    path: PathBuf,
    started: Instant,
}
#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct DiskMetric {
    mount: String,
    name: String,
    used: u64,
    total: u64,
}
#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct Metrics {
    cpu: f32,
    cores: Vec<f32>,
    used_memory: u64,
    total_memory: u64,
    used_swap: u64,
    total_swap: u64,
    disks: Vec<DiskMetric>,
    net_down: f64,
    net_up: f64,
    uptime: u64,
}
const METRIC_BLOCKS: [&str; 6] = ["cpu", "memory", "swap", "disk", "network", "uptime"];
struct LatestMetrics(Mutex<Metrics>);

/// Documents for code widgets, served from the stillcode:// protocol. Each
/// document is addressed by a hash of its contents.
#[derive(Default)]
struct CodeDocuments(Mutex<(HashMap<String, String>, VecDeque<String>)>);
const MAX_CODE_DOCUMENTS: usize = 256;
/// Code widgets get no network, no navigation and no access to the app. The
/// frame is also sandboxed without same-origin, so it can't reach its parent.
const CODE_CSP: &str = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; \
style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; \
connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; sandbox allow-scripts";
fn persist(engine: &Engine) -> Result<(), String> {
    let c = engine.config.lock().map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec_pretty(&*c).map_err(|e| e.to_string())?;
    fs::create_dir_all(engine.path.parent().unwrap()).map_err(|e| e.to_string())?;
    let tmp = engine.path.with_extension("tmp");
    fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    fs::rename(tmp, &engine.path).map_err(|e| e.to_string())
}
fn publish(app: &tauri::AppHandle) -> Config {
    let e = app.state::<Engine>();
    *e.dirty.lock().unwrap() = true;
    let c = e.config.lock().unwrap().clone();
    let _ = app.emit("config-changed", &c);
    c
}
fn flags(app: &tauri::AppHandle, w: &Widget) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(&format!("widget-{}", w.id)) {
        win.set_ignore_cursor_events(w.click_through)
            .map_err(|e| e.to_string())?;
        // The desktop layer is handled in desktop.rs; Tauri's own "always on
        // bottom" would keep widgets under the desktop during Show desktop.
        win.set_always_on_bottom(false)
            .map_err(|e| e.to_string())?;
        win.set_always_on_top(w.always_on_top)
            .map_err(|e| e.to_string())?;
        surface::apply(&win, w)?;
        if w.enabled { win.show() } else { win.hide() }.map_err(|e| e.to_string())?;
    }
    Ok(())
}
fn create_widget(app: &tauri::AppHandle, w: &Widget) -> Result<(), String> {
    let win = WebviewWindowBuilder::new(
        app,
        format!("widget-{}", w.id),
        WebviewUrl::App(format!("index.html?widget={}", w.id).into()),
    )
    .title(format!("Still · {}", w.name))
    .inner_size(w.width, w.height)
    .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
    .max_inner_size(MAX_WIDTH, MAX_HEIGHT)
    .position(w.x, w.y)
    .transparent(true)
    .decorations(false)
    .shadow(false)
    .skip_taskbar(true)
    .resizable(true)
    .visible(false)
    .focused(false)
    .build()
    .map_err(|e| e.to_string())?;
    let id = w.id.clone();
    let handle = app.clone();
    let geometry_win = win.clone();
    win.on_window_event(move |event| {
        if matches!(
            event,
            tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_)
        ) {
            if let (Ok(p), Ok(s), Ok(scale)) = (
                geometry_win.outer_position(),
                geometry_win.inner_size(),
                geometry_win.scale_factor(),
            ) {
                if s.width == 0 || s.height == 0 {
                    return;
                }
                let engine = handle.state::<Engine>();
                let mut resized = false;
                {
                    let mut c = engine.config.lock().unwrap();
                    if let Some(w) = c.widgets.get_mut(&id) {
                        let p = p.to_logical::<f64>(scale);
                        let s = s.to_logical::<f64>(scale);
                        resized = w.width != s.width || w.height != s.height;
                        w.x = p.x;
                        w.y = p.y;
                        w.width = s.width.clamp(MIN_WIDTH, MAX_WIDTH);
                        w.height = s.height.clamp(MIN_HEIGHT, MAX_HEIGHT);
                    }
                }
                *engine.dirty.lock().unwrap() = true;
                if resized && matches!(event, tauri::WindowEvent::Resized(_)) {
                    let w = engine.config.lock().unwrap().widgets.get(&id).cloned();
                    if let Some(w) = w {
                        let _ = surface::clip(&geometry_win, &w);
                    }
                }
            }
        }
    });
    flags(app, w)
}
#[derive(serde::Serialize)]
struct SnapRect {
    id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}
#[derive(serde::Serialize)]
struct SnapTargets {
    widgets: Vec<SnapRect>,
    areas: Vec<SnapRect>,
}
/// Where the other visible widgets and the screens' work areas are, in
/// physical pixels, so a widget being dragged can snap to them.
#[tauri::command]
fn snap_targets(app: tauri::AppHandle, webview: tauri::Webview) -> SnapTargets {
    let me = webview.label().to_string();
    let ids: Vec<String> = app
        .state::<Engine>()
        .config
        .lock()
        .unwrap()
        .widgets
        .values()
        .filter(|w| w.enabled)
        .map(|w| w.id.clone())
        .collect();
    let widgets = ids
        .into_iter()
        .filter_map(|id| {
            let label = format!("widget-{id}");
            if label == me {
                return None;
            }
            let win = app.get_webview_window(&label)?;
            let p = win.outer_position().ok()?;
            let s = win.outer_size().ok()?;
            Some(SnapRect {
                id,
                x: p.x as f64,
                y: p.y as f64,
                width: s.width as f64,
                height: s.height as f64,
            })
        })
        .collect();
    let areas = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let a = m.work_area();
            SnapRect {
                id: String::new(),
                x: a.position.x as f64,
                y: a.position.y as f64,
                width: a.size.width as f64,
                height: a.size.height as f64,
            }
        })
        .collect();
    SnapTargets { widgets, areas }
}
#[tauri::command]
fn get_config(engine: State<Engine>) -> Config {
    engine.config.lock().unwrap().clone()
}
#[tauri::command]
async fn list_audio_outputs() -> Result<Vec<String>, String> {
    audio::output_devices()
}
#[tauri::command]
fn get_metrics(metrics: State<LatestMetrics>) -> Metrics {
    metrics.0.lock().unwrap().clone()
}
#[tauri::command]
fn stage_code(documents: State<CodeDocuments>, document: String) -> Result<String, String> {
    if document.len() > 512 * 1024 {
        return Err("Widget code must be smaller than 128 KB".into());
    }
    let mut hasher = DefaultHasher::new();
    document.hash(&mut hasher);
    let token = format!("{:016x}{:x}", hasher.finish(), document.len());
    let mut store = documents.0.lock().unwrap();
    let (docs, order) = &mut *store;
    if !docs.contains_key(&token) {
        docs.insert(token.clone(), document);
        order.push_back(token.clone());
        while order.len() > MAX_CODE_DOCUMENTS {
            if let Some(old) = order.pop_front() {
                docs.remove(&old);
            }
        }
    }
    Ok(token)
}
#[tauri::command]
fn audio_subscribe(webview: tauri::Webview, demand: State<audio::AudioDemand>, active: bool) {
    demand
        .0
        .lock()
        .unwrap()
        .insert(webview.label().to_string(), active);
}
#[tauri::command]
fn media_subscribe(
    webview: tauri::Webview,
    demand: State<media::MediaDemand>,
    latest: State<media::LatestMedia>,
    active: bool,
) -> Option<media::Media> {
    demand
        .0
        .lock()
        .unwrap()
        .insert(webview.label().to_string(), active);
    latest.0.lock().unwrap().clone()
}
/// Play, pause, skip or seek in the app that's playing. Widgets need the
/// "playback" permission; the manager window can always ask.
#[tauri::command]
async fn media_control(
    webview: tauri::Webview,
    engine: State<'_, Engine>,
    action: String,
    position: Option<f64>,
) -> Result<bool, String> {
    let label = webview.label().to_string();
    if label != "main" {
        let allowed = label.strip_prefix("widget-").is_some_and(|id| {
            engine.config.lock().unwrap().widgets.get(id).is_some_and(|w| {
                w.enabled && w.code.permissions.iter().any(|p| p == "playback")
            })
        });
        if !allowed {
            return Err("This widget can't control playback".into());
        }
    }
    tauri::async_runtime::spawn_blocking(move || media::control(&action, position))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn flush_settings(engine: State<Engine>) -> Result<(), String> {
    persist(&engine)
}
#[tauri::command]
async fn patch_widget(
    app: tauri::AppHandle,
    id: String,
    patch: serde_json::Value,
) -> Result<Config, String> {
    if ["id", "kind", "x", "y", "width", "height"]
        .iter()
        .any(|key| patch.get(*key).is_some())
    {
        return Err("Identity and geometry are read-only".into());
    }
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    let (previous, mut next) = {
        let c = engine.config.lock().unwrap();
        let previous = c.widgets.get(&id).ok_or("Widget not found")?.clone();
        let mut value = serde_json::to_value(&previous).unwrap();
        if let (Some(target), Some(p)) = (value.as_object_mut(), patch.as_object()) {
            for key in ["values", "code"] {
                if p.contains_key(key) {
                    target.remove(key);
                }
            }
        }
        merge(&mut value, patch);
        let next: Widget = serde_json::from_value(value).map_err(|e| e.to_string())?;
        validate(&next)?;
        if next.appearance.font.starts_with("font-")
            && !c.fonts.iter().any(|f| f.family == next.appearance.font)
        {
            return Err("Font is not installed".into());
        }
        (previous, next)
    };
    if previous.enabled != next.enabled
        || previous.click_through != next.click_through
        || previous.always_on_top != next.always_on_top
        || previous.appearance.blur_mode != next.appearance.blur_mode
        || previous.appearance.radius != next.appearance.radius
    {
        if let Err(e) = flags(&app, &next) {
            let _ = flags(&app, &previous);
            return Err(e);
        }
    }
    {
        let mut c = engine.config.lock().unwrap();
        if let Some(current) = c.widgets.get(&id) {
            next.x = current.x;
            next.y = current.y;
            next.width = current.width;
            next.height = current.height;
        }
        c.widgets.insert(id, next);
    }
    Ok(publish(&app))
}
#[tauri::command]
async fn install_widget(
    app: tauri::AppHandle,
    package: serde_json::Value,
    source: Option<String>,
) -> Result<String, String> {
    let package = parse_package(package)?;
    if package.format != "still-widget" || package.version != 1 {
        return Err("Unsupported widget package format".into());
    }
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    if engine.config.lock().unwrap().widgets.len() >= 64 {
        return Err("The widget limit is 64".into());
    }
    let id = format!(
        "{}-{}",
        package.kind,
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_micros()
    );
    let mut w = make_widget(package, id.clone(), source.unwrap_or_default())?;
    validate(&w)?;
    {
        let c = engine.config.lock().unwrap();
        if w.appearance.font.starts_with("font-")
            && !c.fonts.iter().any(|f| f.family == w.appearance.font)
        {
            return Err("Import the package font first".into());
        }
        w.x += ((c.widgets.len() % 6) * 28) as f64;
        w.y += ((c.widgets.len() % 6) * 28) as f64;
    }
    engine
        .config
        .lock()
        .unwrap()
        .widgets
        .insert(id.clone(), w.clone());
    if let Err(e) = create_widget(&app, &w) {
        engine.config.lock().unwrap().widgets.remove(&id);
        if let Some(win) = app.get_webview_window(&format!("widget-{id}")) {
            let _ = win.destroy();
        }
        return Err(e);
    }
    publish(&app);
    Ok(id)
}
#[tauri::command]
async fn uninstall_widget(app: tauri::AppHandle, id: String) -> Result<Config, String> {
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    if let Some(win) = app.get_webview_window(&format!("widget-{id}")) {
        #[cfg(windows)]
        if let Ok(hwnd) = win.hwnd() {
            desktop::forget(hwnd.0 as _);
        }
        win.destroy().map_err(|e| e.to_string())?;
    }
    app.state::<audio::AudioDemand>()
        .0
        .lock()
        .unwrap()
        .remove(&format!("widget-{id}"));
    app.state::<media::MediaDemand>()
        .0
        .lock()
        .unwrap()
        .remove(&format!("widget-{id}"));
    engine.config.lock().unwrap().widgets.remove(&id);
    Ok(publish(&app))
}
#[tauri::command]
async fn update_settings(app: tauri::AppHandle, settings: Settings) -> Result<Config, String> {
    validate_settings(&settings)?;
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    engine.config.lock().unwrap().settings = settings;
    Ok(publish(&app))
}
#[tauri::command]
async fn import_font(
    app: tauri::AppHandle,
    name: String,
    data: Vec<u8>,
) -> Result<FontAsset, String> {
    if data.len() < 12 || data.len() > 8 * 1024 * 1024 || name.len() > 120 {
        return Err("Choose a font file smaller than 8 MB".into());
    }
    if ![b"\x00\x01\x00\x00", b"OTTO", b"wOFF", b"wOF2", b"true"]
        .iter()
        .any(|magic| data.starts_with(*magic))
    {
        return Err("Supported fonts: TTF, OTF, WOFF and WOFF2".into());
    }
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    if engine.config.lock().unwrap().fonts.len() >= 32 {
        return Err("The imported font limit is 32".into());
    }
    let id = format!(
        "font-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_micros()
    );
    let dir = engine.path.parent().unwrap().join("fonts");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(dir.join(&id), data).map_err(|e| e.to_string())?;
    let font = FontAsset {
        id: id.clone(),
        family: id,
        name,
    };
    engine.config.lock().unwrap().fonts.push(font.clone());
    publish(&app);
    Ok(font)
}
#[tauri::command]
fn read_font(engine: State<Engine>, id: String) -> Result<Vec<u8>, String> {
    if !safe_id(&id)
        || !engine
            .config
            .lock()
            .unwrap()
            .fonts
            .iter()
            .any(|f| f.id == id)
    {
        return Err("Font not found".into());
    }
    fs::read(engine.path.parent().unwrap().join("fonts").join(id)).map_err(|e| e.to_string())
}
#[tauri::command]
async fn remove_font(app: tauri::AppHandle, id: String) -> Result<Config, String> {
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    {
        let mut c = engine.config.lock().unwrap();
        if c.widgets.values().any(|w| w.appearance.font == id) {
            return Err("Choose another font for widgets using this font first".into());
        }
        c.fonts.retain(|f| f.id != id);
    }
    if safe_id(&id) {
        let _ = fs::remove_file(engine.path.parent().unwrap().join("fonts").join(id));
    }
    Ok(publish(&app))
}
#[tauri::command]
async fn open_editor(app: tauri::AppHandle, id: Option<String>) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("main") {
        w.show().map_err(|e| e.to_string())?;
        w.unminimize().map_err(|e| e.to_string())?;
        w.set_focus().map_err(|e| e.to_string())?;
        if let Some(id) = id {
            let _ = w.emit("select-widget", id);
        }
    }
    Ok(())
}
fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
fn new_id(prefix: &str, n: usize) -> String {
    let micros = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_micros())
        .unwrap_or(0);
    format!("{prefix}-{micros}{n:02}")
}
/// Saves the widgets on the desktop as a new setup, or into an existing one.
#[tauri::command]
async fn save_setup(
    app: tauri::AppHandle,
    name: String,
    replace: Option<String>,
) -> Result<Config, String> {
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    {
        let mut c = engine.config.lock().unwrap();
        let widgets: Vec<Widget> = c.widgets.values().cloned().collect();
        if widgets.is_empty() {
            return Err("Add a widget before saving a setup".into());
        }
        match replace {
            Some(id) => {
                let setup = c
                    .setups
                    .iter_mut()
                    .find(|s| s.id == id)
                    .ok_or("That setup no longer exists")?;
                setup.widgets = widgets;
                setup.saved = now_ms();
            }
            None => {
                if c.setups.len() >= MAX_SETUPS {
                    return Err(format!("You can keep up to {MAX_SETUPS} setups"));
                }
                let setup = Setup {
                    id: new_id("setup", 0),
                    name: name.trim().into(),
                    saved: now_ms(),
                    widgets,
                };
                validate_setup(&setup)?;
                c.setups.push(setup);
            }
        }
    }
    Ok(publish(&app))
}
#[tauri::command]
async fn rename_setup(app: tauri::AppHandle, id: String, name: String) -> Result<Config, String> {
    validate_setup_name(&name)?;
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    {
        let mut c = engine.config.lock().unwrap();
        let setup = c.setups.iter_mut().find(|s| s.id == id).ok_or("That setup no longer exists")?;
        setup.name = name.trim().into();
    }
    Ok(publish(&app))
}
#[tauri::command]
async fn delete_setup(app: tauri::AppHandle, id: String) -> Result<Config, String> {
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    engine.config.lock().unwrap().setups.retain(|s| s.id != id);
    Ok(publish(&app))
}
/// Adds a setup from a file. Fonts it uses are imported first, with
/// import_font; any still missing fall back to the default font.
#[tauri::command]
async fn add_setup(
    app: tauri::AppHandle,
    name: String,
    widgets: Vec<serde_json::Value>,
) -> Result<Config, String> {
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    {
        let mut c = engine.config.lock().unwrap();
        if c.setups.len() >= MAX_SETUPS {
            return Err(format!("You can keep up to {MAX_SETUPS} setups"));
        }
        let mut list = Vec::new();
        for (i, value) in widgets.into_iter().enumerate() {
            let mut w: Widget = serde_json::from_value(value)
                .map_err(|e| format!("Widget {} in the setup isn't valid: {e}", i + 1))?;
            w.id = new_id(&w.kind, i);
            fix_fonts(&c, &mut w);
            list.push(w);
        }
        let setup = Setup {
            id: new_id("setup", 0),
            name: name.trim().into(),
            saved: now_ms(),
            widgets: list,
        };
        validate_setup(&setup)?;
        c.setups.push(setup);
    }
    Ok(publish(&app))
}
/// Puts a widget whose center isn't on any screen near the top-left of the
/// main screen, e.g. after loading a setup made on another PC.
fn keep_on_screen(app: &tauri::AppHandle, win: &tauri::WebviewWindow, n: usize) {
    let (Ok(p), Ok(s)) = (win.outer_position(), win.outer_size()) else {
        return;
    };
    let (cx, cy) = (p.x + s.width as i32 / 2, p.y + s.height as i32 / 2);
    let monitors = app.available_monitors().unwrap_or_default();
    let visible = monitors.iter().any(|m| {
        let (mp, ms) = (m.position(), m.size());
        cx >= mp.x && cy >= mp.y && cx < mp.x + ms.width as i32 && cy < mp.y + ms.height as i32
    });
    if visible {
        return;
    }
    if let Ok(Some(m)) = app.primary_monitor() {
        let area = m.work_area();
        let step = (24.0 * m.scale_factor()) as i32;
        let _ = win.set_position(tauri::PhysicalPosition::new(
            area.position.x + step * (2 + n as i32 % 8),
            area.position.y + step * (2 + n as i32 % 8),
        ));
    }
}
/// Replaces the widgets on the desktop with the ones in a setup.
#[tauri::command]
async fn apply_setup(app: tauri::AppHandle, id: String) -> Result<Config, String> {
    let engine = app.state::<Engine>();
    let _guard = engine.updates.lock().await;
    let (old, new) = {
        let c = engine.config.lock().unwrap();
        let setup = c.setups.iter().find(|s| s.id == id).ok_or("That setup no longer exists")?;
        let mut new = Vec::new();
        for (i, w) in setup.widgets.iter().enumerate() {
            let mut w = w.clone();
            w.id = new_id(&w.kind, i);
            fix_fonts(&c, &mut w);
            validate(&w)?;
            new.push(w);
        }
        (c.widgets.keys().cloned().collect::<Vec<_>>(), new)
    };
    for id in old {
        let label = format!("widget-{id}");
        if let Some(win) = app.get_webview_window(&label) {
            #[cfg(windows)]
            if let Ok(hwnd) = win.hwnd() {
                desktop::forget(hwnd.0 as _);
            }
            let _ = win.destroy();
        }
        app.state::<audio::AudioDemand>().0.lock().unwrap().remove(&label);
        app.state::<media::MediaDemand>().0.lock().unwrap().remove(&label);
    }
    engine.config.lock().unwrap().widgets = new.iter().map(|w| (w.id.clone(), w.clone())).collect();
    let mut problems = Vec::new();
    for (n, w) in new.iter().enumerate() {
        match create_widget(&app, w) {
            Ok(()) => {
                if let Some(win) = app.get_webview_window(&format!("widget-{}", w.id)) {
                    keep_on_screen(&app, &win, n);
                }
            }
            Err(e) => problems.push(format!("{}: {e}", w.name)),
        }
    }
    let config = publish(&app);
    if !problems.is_empty() {
        let _ = app.emit("engine-error", format!("Some widgets didn't open. {}", problems.join("; ")));
    }
    Ok(config)
}
#[tauri::command]
async fn reset_positions(app: tauri::AppHandle) -> Result<(), String> {
    let main = app
        .get_webview_window("main")
        .ok_or("Manager unavailable")?;
    let m = main
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("Display unavailable")?;
    let scale = m.scale_factor();
    let p = m.position().to_logical::<f64>(scale);
    let ids: Vec<String> = app
        .state::<Engine>()
        .config
        .lock()
        .unwrap()
        .widgets
        .keys()
        .cloned()
        .collect();
    for (i, id) in ids.iter().enumerate() {
        if let Some(w) = app.get_webview_window(&format!("widget-{id}")) {
            w.set_position(tauri::LogicalPosition::new(
                p.x + 40.0 + ((i / 3) % 3) as f64 * 380.0,
                p.y + 60.0 + (i % 3) as f64 * 250.0,
            ))
            .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
#[tauri::command]
async fn get_wallpaper_info() -> wallpaper::WallpaperInfo {
    wallpaper::info()
}
#[tauri::command]
async fn get_wallpaper() -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(wallpaper::read()?))
}
#[tauri::command]
fn update_status(updates: State<updates::Updates>) -> updates::UpdateStatus {
    updates.status()
}
#[tauri::command]
async fn check_for_updates(app: tauri::AppHandle) -> updates::UpdateStatus {
    updates::check(app, false, true, save_before_exit).await
}
#[tauri::command]
fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    updates::install(&app)
}
#[tauri::command]
fn open_releases() -> Result<(), String> {
    // A fixed address; nothing from the page or a widget reaches this.
    std::process::Command::new("explorer")
        .arg(updates::RELEASES_URL)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}
/// The installer closes Still without the usual exit path, so save first.
fn save_before_exit(app: &tauri::AppHandle) {
    let _ = persist(&app.state::<Engine>());
}
#[tauri::command]
fn finish_startup(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let duration = std::env::var("STILL_SPLASH_HOLD_MS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(1800)
            .clamp(1800, 15000);
        std::thread::sleep(
            Duration::from_millis(duration).saturating_sub(app.state::<Engine>().started.elapsed()),
        );
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.set_focus();
        }
        if let Some(w) = app.get_webview_window("splash") {
            let _ = w.close();
        }
    });
}
#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}
#[tauri::command]
fn close_manager(app: tauri::AppHandle) {
    if app
        .state::<Engine>()
        .config
        .lock()
        .unwrap()
        .settings
        .close_to_tray
    {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.hide();
        }
    } else {
        app.exit(0);
    }
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .register_uri_scheme_protocol("stillcode", |ctx, request| {
            let token = request.uri().path().trim_start_matches('/').to_string();
            let documents = ctx.app_handle().state::<CodeDocuments>();
            let document = documents.0.lock().unwrap().0.get(&token).cloned();
            let builder = tauri::http::Response::builder()
                .header("Cache-Control", "no-store")
                .header("X-Content-Type-Options", "nosniff");
            match document {
                Some(html) => builder
                    .header("Content-Type", "text/html; charset=utf-8")
                    .header("Content-Security-Policy", CODE_CSP)
                    .body(html.into_bytes()),
                None => builder.status(404).body(Vec::new()),
            }
            .unwrap()
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            get_metrics,
            patch_widget,
            install_widget,
            uninstall_widget,
            update_settings,
            import_font,
            read_font,
            list_audio_outputs,
            remove_font,
            flush_settings,
            open_editor,
            reset_positions,
            finish_startup,
            get_wallpaper_info,
            get_wallpaper,
            stage_code,
            audio_subscribe,
            media_subscribe,
            media_control,
            snap_targets,
            save_setup,
            rename_setup,
            delete_setup,
            add_setup,
            apply_setup,
            update_status,
            check_for_updates,
            install_update,
            open_releases,
            quit,
            close_manager
        ])
        .setup(|app| {
            let path = std::env::var_os("STILL_DATA_DIR")
                .map(PathBuf::from)
                .unwrap_or(app.path().app_config_dir()?)
                .join("widgets.json");
            let mut config = fs::read(&path)
                .ok()
                .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
                .and_then(|mut v| {
                    migrate_config_value(&mut v);
                    serde_json::from_value::<Config>(v).ok()
                })
                .filter(validate_config)
                .unwrap_or_else(defaults);
            if config.schema_version < SCHEMA_VERSION {
                let backup =
                    path.with_extension(format!("v{}.backup.json", config.schema_version));
                if !backup.exists() {
                    let _ = fs::copy(&path, backup);
                }
                config.schema_version = SCHEMA_VERSION;
            }
            app.manage(Engine {
                config: Mutex::new(config.clone()),
                dirty: Mutex::new(true),
                updates: tauri::async_runtime::Mutex::new(()),
                path,
                started: Instant::now(),
            });
            app.manage(LatestMetrics(Mutex::new(Metrics::default())));
            app.manage(CodeDocuments::default());
            app.manage(audio::AudioDemand::default());
            app.manage(media::MediaDemand::default());
            app.manage(media::LatestMedia::default());
            app.manage(updates::Updates::new(app.handle()));
            // setup runs on the main thread, whose message loop delivers the hook's events.
            desktop::install();
            updates::spawn(
                app.handle().clone(),
                |app| app.state::<Engine>().config.lock().unwrap().settings.auto_update,
                save_before_exit,
            );
            audio::spawn(
                app.handle().clone(),
                |app| {
                    let engine = app.state::<Engine>();
                    audio::wanted_by(app, |id| {
                        engine.config.lock().unwrap().widgets.get(id).is_some_and(|w| {
                            w.enabled && w.code.permissions.iter().any(|p| p == "audio")
                        })
                    })
                },
                |app| {
                    let engine = app.state::<Engine>();
                    let output = engine.config.lock().unwrap().settings.audio_output.clone();
                    output
                },
            );
            media::spawn(app.handle().clone(), |app| {
                let engine = app.state::<Engine>();
                audio::wanted_in(app, &app.state::<media::MediaDemand>().0, |id| {
                    engine.config.lock().unwrap().widgets.get(id).is_some_and(|w| {
                        w.enabled && w.code.permissions.iter().any(|p| p == "media")
                    })
                })
            });
            for w in config.widgets.values() {
                create_widget(app.handle(), w)?;
            }
            let show = MenuItem::with_id(app, "show", "Open Still", true, None::<&str>)?;
            let recover =
                MenuItem::with_id(app, "recover", "Make widgets clickable", true, None::<&str>)?;
            let update_item =
                MenuItem::with_id(app, "update", "Check for updates", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Still", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &recover, &update_item, &quit_item])?;
            // The tray item turns into "Restart to update" once a download is ready.
            let tray_update = update_item.clone();
            app.listen_any("update-status", move |event| {
                if let Ok(status) = serde_json::from_str::<serde_json::Value>(event.payload()) {
                    let label = match (status["state"].as_str(), status["version"].as_str()) {
                        (Some("ready"), Some(v)) => format!("Restart to update to {v}"),
                        (Some("available"), Some(v)) => format!("Get Still {v}"),
                        _ => "Check for updates".into(),
                    };
                    let _ = tray_update.set_text(label);
                }
            });
            TrayIconBuilder::new()
                .icon(tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/icon.png"
                ))?)
                .tooltip("Still")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        let h = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = open_editor(h, None).await;
                        });
                    }
                    "recover" => {
                        let h = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let ids: Vec<String> = h
                                .state::<Engine>()
                                .config
                                .lock()
                                .unwrap()
                                .widgets
                                .keys()
                                .cloned()
                                .collect();
                            for id in ids {
                                let _ = patch_widget(
                                    h.clone(),
                                    id,
                                    serde_json::json!({"clickThrough":false}),
                                )
                                .await;
                            }
                        });
                    }
                    "update" => {
                        let h = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let status = h.state::<updates::Updates>().status();
                            match (status.state.as_str(), status.installed) {
                                ("ready", _) => {
                                    if let Err(e) = updates::install(&h) {
                                        let _ = h.emit("engine-error", e);
                                    }
                                }
                                ("available", false) => {
                                    let _ = open_releases();
                                }
                                _ => {
                                    let _ = open_editor(h.clone(), None).await;
                                    updates::check(h, false, true, save_before_exit).await;
                                }
                            }
                        });
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut sys = System::new();
                sys.refresh_cpu_usage();
                let storage = DiskRefreshKind::nothing().with_storage();
                let mut disks = Disks::new_with_refreshed_list_specifics(storage);
                let mut networks = Networks::new_with_refreshed_list();
                let mut network_sampled = Instant::now();
                let mut wallpaper_seen: Option<wallpaper::WallpaperInfo> = None;
                let mut tick: u64 = 0;
                loop {
                    std::thread::sleep(Duration::from_secs(1));
                    tick += 1;
                    let e = handle.state::<Engine>();
                    let dirty = {
                        let mut d = e.dirty.lock().unwrap();
                        let value = *d;
                        *d = false;
                        value
                    };
                    if dirty {
                        if let Err(error) = persist(&e) {
                            *e.dirty.lock().unwrap() = true;
                            let _ = handle
                                .emit("engine-error", format!("Could not save settings: {error}"));
                        } else {
                            let c = e.config.lock().unwrap().clone();
                            let _ = handle.emit("config-changed", c);
                        }
                    }
                    let (active, blurs_wallpaper) = {
                        let c = e.config.lock().unwrap();
                        let enabled = || c.widgets.values().filter(|w| w.enabled);
                        (
                            enabled().any(|w| {
                                w.kind == "system"
                                    || w.code.permissions.iter().any(|p| p == "metrics")
                                    || w.blocks
                                        .iter()
                                        .any(|b| METRIC_BLOCKS.contains(&b.kind.as_str()))
                            }),
                            enabled().any(|w| w.appearance.blur_mode == "wallpaper"),
                        )
                    };
                    let active = active
                        || handle
                            .get_webview_window("main")
                            .is_some_and(|w| w.is_visible().unwrap_or(false));
                    // Slideshows and theme changes replace the wallpaper file.
                    if blurs_wallpaper && tick % 5 == 0 {
                        let info = wallpaper::info();
                        if wallpaper_seen.as_ref().is_some_and(|seen| seen != &info) {
                            let _ = handle.emit("wallpaper-changed", &info);
                        }
                        wallpaper_seen = Some(info);
                    }
                    if active {
                        sys.refresh_cpu_usage();
                        sys.refresh_memory();
                        if tick % 30 == 0 {
                            disks = Disks::new_with_refreshed_list_specifics(storage);
                        } else if tick % 5 == 0 {
                            disks.refresh_specifics(true, storage);
                        }
                        networks.refresh(true);
                        let elapsed = network_sampled.elapsed().as_secs_f64().max(0.001);
                        network_sampled = Instant::now();
                        let (received, transmitted) = networks
                            .list()
                            .values()
                            .fold((0u64, 0u64), |(r, t), n| (r + n.received(), t + n.transmitted()));
                        let m = Metrics {
                            cpu: sys.global_cpu_usage(),
                            cores: sys.cpus().iter().map(|c| c.cpu_usage()).collect(),
                            used_memory: sys.used_memory(),
                            total_memory: sys.total_memory(),
                            used_swap: sys.used_swap(),
                            total_swap: sys.total_swap(),
                            disks: disks
                                .list()
                                .iter()
                                .filter(|d| d.total_space() > 0)
                                .map(|d| DiskMetric {
                                    mount: d.mount_point().to_string_lossy().into_owned(),
                                    name: d.name().to_string_lossy().into_owned(),
                                    used: d.total_space().saturating_sub(d.available_space()),
                                    total: d.total_space(),
                                })
                                .collect(),
                            net_down: received as f64 / elapsed,
                            net_up: transmitted as f64 / elapsed,
                            uptime: System::uptime(),
                        };
                        *handle.state::<LatestMetrics>().0.lock().unwrap() = m.clone();
                        let _ = handle.emit("metrics", m);
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    close_manager(window.app_handle().clone());
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Failed to initialize Still")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                let _ = persist(&app.state::<Engine>());
            }
        });
}
