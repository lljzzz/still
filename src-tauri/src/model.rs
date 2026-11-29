use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

pub const SCHEMA_VERSION: u32 = 3;
pub const MIN_WIDTH: f64 = 120.0;
pub const MAX_WIDTH: f64 = 1600.0;
pub const MIN_HEIGHT: f64 = 60.0;
pub const MAX_HEIGHT: f64 = 1200.0;
pub const METRICS: [&str; 7] = ["cpu", "cores", "memory", "swap", "disk", "network", "uptime"];
const BLOCKS: [&str; 9] = [
    "text", "time", "date", "cpu", "memory", "swap", "disk", "network", "uptime",
];
/// Package options that map directly onto widget fields.
const OPTION_KEYS: [&str; 13] = [
    "showSeconds",
    "hour24",
    "showDay",
    "showDate",
    "secondsBar",
    "dateFormat",
    "leadingZero",
    "metrics",
    "meterStyle",
    "title",
    "showTitle",
    "showDetails",
    "disk",
];

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Appearance {
    pub accent: String,
    pub background: String,
    pub text_color: String,
    pub opacity: f64,
    /// Blur strength in px for the wallpaper blur.
    pub blur: f64,
    /// "off", "wallpaper" or "acrylic".
    pub blur_mode: String,
    pub radius: f64,
    pub font: String,
    pub scale: f64,
    pub animations: bool,
    pub border_width: f64,
    pub border_color: String,
    pub border_opacity: f64,
    pub align: String,
    pub font_weight: u32,
    pub padding: f64,
    pub muted_opacity: f64,
    pub text_shadow: bool,
    pub markers: bool,
}
impl Default for Appearance {
    fn default() -> Self {
        Self {
            accent: "#b8cba2".into(),
            background: "#181d19".into(),
            text_color: "#eef1e6".into(),
            opacity: 0.68,
            blur: 16.0,
            blur_mode: "off".into(),
            radius: 16.0,
            font: "Manrope".into(),
            scale: 1.0,
            animations: true,
            border_width: 0.0,
            border_color: "#ffffff".into(),
            border_opacity: 0.15,
            align: "left".into(),
            font_weight: 400,
            padding: 24.0,
            muted_opacity: 0.75,
            text_shadow: false,
            markers: true,
        }
    }
}
fn yes() -> bool {
    true
}
fn date_long() -> String {
    "long".into()
}
fn bars() -> String {
    "bars".into()
}
fn system_title() -> String {
    "System".into()
}
fn default_metrics() -> Vec<String> {
    vec!["cpu".into(), "memory".into()]
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Block {
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub text: String,
    #[serde(default = "block_size")]
    pub size: f64,
}
fn block_size() -> f64 {
    18.0
}
/// A setting declared by a code widget's author, shown as a control in the editor.
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Field {
    pub key: String,
    pub label: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(rename = "default")]
    pub default_value: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
}
/// HTML, CSS and JavaScript for a code widget. It runs in a sandboxed frame
/// with no network, file or app access.
#[derive(Clone, Serialize, Deserialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Code {
    pub html: String,
    pub css: String,
    pub js: String,
    pub fields: Vec<Field>,
    /// Any of "audio", "metrics", "media" (now playing) and "playback"
    /// (play, pause, skip and seek).
    pub permissions: Vec<String>,
}
pub const MAX_CODE_BYTES: usize = 128 * 1024;
/// Fonts that ship with Still. Imported fonts are named "font-<id>".
pub const BUILTIN_FONTS: [&str; 3] = ["Manrope", "DM Sans", "Consolas"];
const FIELD_TYPES: [&str; 6] = ["number", "color", "toggle", "text", "select", "font"];
const PERMISSIONS: [&str; 4] = ["audio", "metrics", "media", "playback"];

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Widget {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub enabled: bool,
    pub click_through: bool,
    pub always_on_top: bool,
    /// A locked widget can't be dragged, and code widgets get the mouse.
    #[serde(default)]
    pub locked: bool,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub appearance: Appearance,
    pub show_seconds: bool,
    pub hour24: bool,
    #[serde(default = "yes")]
    pub show_day: bool,
    #[serde(default = "yes")]
    pub show_date: bool,
    #[serde(default = "yes")]
    pub seconds_bar: bool,
    #[serde(default = "date_long")]
    pub date_format: String,
    #[serde(default = "yes")]
    pub leading_zero: bool,
    #[serde(default = "default_metrics")]
    pub metrics: Vec<String>,
    #[serde(default = "bars")]
    pub meter_style: String,
    #[serde(default = "system_title")]
    pub title: String,
    #[serde(default = "yes")]
    pub show_title: bool,
    #[serde(default = "yes")]
    pub show_details: bool,
    #[serde(default)]
    pub disk: String,
    #[serde(default)]
    pub blocks: Vec<Block>,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub code: Code,
    /// Current values for the code's fields, by key.
    #[serde(default)]
    pub values: BTreeMap<String, Value>,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FontAsset {
    pub id: String,
    pub name: String,
    pub family: String,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Settings {
    pub close_to_tray: bool,
    /// Check for, download and install updates without asking.
    pub auto_update: bool,
    pub shortcuts: BTreeMap<String, String>,
    /// Playback device that music widgets listen to, by its Windows name,
    /// or "default" to follow the Windows default output.
    pub audio_output: String,
    /// Address of a widget catalog index.json. Empty means the official catalog.
    pub catalog_url: String,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            auto_update: true,
            audio_output: "default".into(),
            shortcuts: [
                ("widgets", "Ctrl+1"),
                ("market", "Ctrl+2"),
                ("settings", "Ctrl+,"),
                ("toggleWidgets", "Ctrl+Shift+H"),
                ("nextWidget", "Alt+ArrowDown"),
                ("previousWidget", "Alt+ArrowUp"),
                ("widgetMenu", "Shift+F10"),
            ]
            .into_iter()
            .map(|(k, v)| (k.into(), v.into()))
            .collect(),
            catalog_url: String::new(),
        }
    }
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Config {
    pub schema_version: u32,
    pub widgets: BTreeMap<String, Widget>,
    #[serde(default)]
    pub fonts: Vec<FontAsset>,
    #[serde(default)]
    pub settings: Settings,
    /// Saved desktops: a set of widgets with their settings and positions.
    #[serde(default)]
    pub setups: Vec<Setup>,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Setup {
    pub id: String,
    pub name: String,
    /// When it was last saved, in Unix milliseconds.
    pub saved: u64,
    pub widgets: Vec<Widget>,
}
pub const MAX_SETUPS: usize = 32;
pub fn validate_setup_name(name: &str) -> Result<(), String> {
    if name.trim().is_empty() || name.chars().count() > 60 {
        return Err("Give the setup a name of up to 60 characters".into());
    }
    Ok(())
}
pub fn validate_setup(s: &Setup) -> Result<(), String> {
    if !safe_id(&s.id) {
        return Err("Invalid setup ID".into());
    }
    validate_setup_name(&s.name)?;
    if s.widgets.is_empty() || s.widgets.len() > 64 {
        return Err("A setup holds 1 to 64 widgets".into());
    }
    let ids: BTreeSet<&String> = s.widgets.iter().map(|w| &w.id).collect();
    if ids.len() != s.widgets.len() {
        return Err("A setup can't hold the same widget twice".into());
    }
    s.widgets.iter().try_for_each(validate)
}
/// Whether a font name is one Still ships with or one the user imported.
pub fn font_installed(c: &Config, family: &str) -> bool {
    BUILTIN_FONTS.contains(&family) || c.fonts.iter().any(|f| f.family == family)
}
/// Points a widget's fonts that aren't installed (any more) back at the
/// default, so a setup still loads after a font was removed.
pub fn fix_fonts(c: &Config, w: &mut Widget) {
    if !font_installed(c, &w.appearance.font) {
        w.appearance.font = "Manrope".into();
    }
    for f in w.code.fields.iter().filter(|f| f.kind == "font") {
        if let Some(Value::String(v)) = w.values.get(&f.key) {
            if !font_installed(c, v) {
                w.values.remove(&f.key);
            }
        }
    }
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WidgetPackage {
    pub format: String,
    pub version: u32,
    pub kind: String,
    pub name: String,
    pub author: String,
    pub description: String,
    #[serde(default)]
    pub appearance: Appearance,
    #[serde(default)]
    pub blocks: Vec<Block>,
    #[serde(default)]
    pub options: serde_json::Map<String, Value>,
    #[serde(default)]
    pub width: Option<f64>,
    #[serde(default)]
    pub height: Option<f64>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub code: Code,
}

/// Version 2 stored `blur` as a boolean that enabled Windows acrylic.
pub fn migrate_appearance(appearance: &mut Value) {
    if let Some(a) = appearance.as_object_mut() {
        if let Some(flag) = a.get("blur").and_then(Value::as_bool) {
            a.insert("blur".into(), Value::from(16.0));
            if !a.contains_key("blurMode") {
                a.insert(
                    "blurMode".into(),
                    Value::from(if flag { "acrylic" } else { "off" }),
                );
            }
        }
    }
}
pub fn migrate_config_value(config: &mut Value) {
    if let Some(widgets) = config.get_mut("widgets").and_then(Value::as_object_mut) {
        for widget in widgets.values_mut() {
            if let Some(a) = widget.get_mut("appearance") {
                migrate_appearance(a);
            }
            // Before 0.3, widgets didn't record where they came from. Built-in
            // widgets are recognizable, so Market can show them as installed.
            if let Some(w) = widget.as_object_mut() {
                let kind = w.get("kind").and_then(Value::as_str).unwrap_or("").to_string();
                // 0.1 profiles have an empty author; 0.2 built-ins say "Still".
                let builtin = matches!(w.get("author").and_then(Value::as_str), None | Some("") | Some("Still"));
                if !w.contains_key("source") && builtin && (kind == "clock" || kind == "system") {
                    w.insert("source".into(), Value::from(format!("builtin:{kind}")));
                }
            }
        }
    }
}
pub fn parse_package(mut value: Value) -> Result<WidgetPackage, String> {
    if let Some(a) = value.get_mut("appearance") {
        migrate_appearance(a);
    }
    serde_json::from_value(value).map_err(|e| format!("Invalid widget package: {e}"))
}

pub fn make_widget(pkg: WidgetPackage, id: String, source: String) -> Result<Widget, String> {
    if pkg.tags.len() > 6 || pkg.tags.iter().any(|t| t.chars().count() > 24) {
        return Err("Packages can have up to 6 tags of 24 characters".into());
    }
    let is_system = pkg.kind == "system";
    let mut w = Widget {
        id,
        kind: pkg.kind,
        name: pkg.name,
        enabled: true,
        click_through: false,
        locked: false,
        always_on_top: false,
        x: 80.0,
        y: if is_system { 360.0 } else { 100.0 },
        width: pkg.width.unwrap_or(360.0),
        height: pkg.height.unwrap_or(if is_system { 220.0 } else { 230.0 }),
        appearance: pkg.appearance,
        show_seconds: true,
        hour24: true,
        show_day: true,
        show_date: true,
        seconds_bar: true,
        date_format: date_long(),
        leading_zero: true,
        metrics: default_metrics(),
        meter_style: bars(),
        title: system_title(),
        show_title: true,
        show_details: true,
        disk: String::new(),
        blocks: pkg.blocks,
        author: pkg.author,
        description: pkg.description,
        source,
        code: pkg.code,
        values: BTreeMap::new(),
    };
    if !w.width.is_finite() || !w.height.is_finite() {
        return Err("Package size is invalid".into());
    }
    w.width = w.width.clamp(MIN_WIDTH, MAX_WIDTH);
    w.height = w.height.clamp(MIN_HEIGHT, MAX_HEIGHT);
    if !pkg.options.is_empty() {
        if let Some(key) = pkg.options.keys().find(|k| !OPTION_KEYS.contains(&k.as_str())) {
            return Err(format!("Unsupported package option: {key}"));
        }
        let mut value = serde_json::to_value(&w).map_err(|e| e.to_string())?;
        merge(&mut value, Value::Object(pkg.options));
        w = serde_json::from_value(value).map_err(|e| format!("Invalid package option: {e}"))?;
    }
    Ok(w)
}
pub fn defaults() -> Config {
    let mut widgets = BTreeMap::new();
    let clock = WidgetPackage {
        format: "still-widget".into(),
        version: 1,
        kind: "clock".into(),
        name: "Clock & date".into(),
        description: "Digital clock with the day, date and optional seconds.".into(),
        author: "Still".into(),
        appearance: Appearance::default(),
        blocks: vec![],
        options: Default::default(),
        width: None,
        height: None,
        tags: vec![],
        code: Code::default(),
    };
    let mut system = clock.clone();
    system.kind = "system".into();
    system.name = "System monitor".into();
    system.description =
        "CPU, memory, disk and network usage. Choose the metrics and the meter style.".into();
    system.height = Some(260.0);
    system.options.insert(
        "metrics".into(),
        serde_json::json!(["cpu", "memory", "disk", "network"]),
    );
    for (id, pkg) in [("clock", clock), ("system", system)] {
        let w = make_widget(pkg, id.into(), format!("builtin:{id}")).expect("valid defaults");
        widgets.insert(id.into(), w);
    }
    Config {
        schema_version: SCHEMA_VERSION,
        widgets,
        fonts: vec![],
        setups: vec![],
        settings: Settings::default(),
    }
}
pub fn safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}
fn hex_color(color: &str) -> bool {
    color.len() == 7 && color.starts_with('#') && color[1..].chars().all(|c| c.is_ascii_hexdigit())
}
pub fn validate(w: &Widget) -> Result<(), String> {
    if !safe_id(&w.id) || !["clock", "system", "custom", "code"].contains(&w.kind.as_str()) {
        return Err("Unsupported widget type or ID".into());
    }
    if w.name.trim().is_empty()
        || w.name.chars().count() > 80
        || w.author.len() > 120
        || w.description.len() > 1000
        || w.source.len() > 120
        || !w
            .source
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_:.".contains(c))
    {
        return Err("Invalid widget metadata".into());
    }
    let a = &w.appearance;
    for color in [&a.accent, &a.background, &a.text_color, &a.border_color] {
        if !hex_color(color) {
            return Err("Colors must be six-digit hex values".into());
        }
    }
    if !BUILTIN_FONTS.contains(&a.font.as_str())
        && !(a.font.starts_with("font-") && safe_id(&a.font))
    {
        return Err("Import the font before selecting it".into());
    }
    if !["left", "center", "right"].contains(&a.align.as_str())
        || !(100..=900).contains(&a.font_weight)
    {
        return Err("Invalid text settings".into());
    }
    if !["off", "wallpaper", "acrylic"].contains(&a.blur_mode.as_str()) {
        return Err("Unsupported blur setting".into());
    }
    for (v, min, max) in [
        (a.opacity, 0.0, 1.0),
        (a.blur, 0.0, 40.0),
        (a.radius, 0.0, 48.0),
        (a.scale, 0.5, 2.0),
        (a.border_width, 0.0, 4.0),
        (a.border_opacity, 0.0, 1.0),
        (a.padding, 0.0, 64.0),
        (a.muted_opacity, 0.2, 1.0),
        (w.width, MIN_WIDTH, MAX_WIDTH),
        (w.height, MIN_HEIGHT, MAX_HEIGHT),
        (w.x, -20000.0, 20000.0),
        (w.y, -20000.0, 20000.0),
    ] {
        if !v.is_finite() || v < min || v > max {
            return Err("Property is out of range".into());
        }
    }
    if !["long", "medium", "short", "numeric", "iso"].contains(&w.date_format.as_str()) {
        return Err("Unsupported date format".into());
    }
    if !["bars", "rings", "graph", "text"].contains(&w.meter_style.as_str()) {
        return Err("Unsupported meter style".into());
    }
    let unique: BTreeSet<&String> = w.metrics.iter().collect();
    if unique.len() != w.metrics.len()
        || w.metrics.iter().any(|m| !METRICS.contains(&m.as_str()))
        || (w.kind == "system" && w.metrics.is_empty())
    {
        return Err("Choose at least one supported metric".into());
    }
    if w.title.chars().count() > 40 || w.disk.len() > 64 {
        return Err("Invalid system monitor settings".into());
    }
    if w.blocks.len() > 12 || (w.kind == "custom" && w.blocks.is_empty()) {
        return Err("Custom widgets need 1–12 blocks".into());
    }
    for block in &w.blocks {
        if !BLOCKS.contains(&block.kind.as_str())
            || block.text.len() > 500
            || !block.size.is_finite()
            || !(8.0..=96.0).contains(&block.size)
        {
            return Err("Invalid widget block".into());
        }
    }
    validate_code(&w.code, &w.kind)?;
    if w.values.len() > 24
        || w.values.iter().any(|(k, v)| !field_key(k) || !field_value(v))
    {
        return Err("Invalid widget settings".into());
    }
    Ok(())
}
fn field_key(key: &str) -> bool {
    let mut chars = key.chars();
    key.len() <= 32
        && chars.next().is_some_and(|c| c.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}
fn field_value(v: &Value) -> bool {
    match v {
        Value::Bool(_) => true,
        Value::Number(n) => n.as_f64().is_some_and(f64::is_finite),
        Value::String(s) => s.len() <= 500,
        _ => false,
    }
}
pub fn validate_code(code: &Code, kind: &str) -> Result<(), String> {
    if code.html.len() + code.css.len() + code.js.len() > MAX_CODE_BYTES {
        return Err("Widget code must be smaller than 128 KB".into());
    }
    if kind == "code" && code.html.trim().is_empty() && code.js.trim().is_empty() {
        return Err("Code widgets need HTML or JavaScript".into());
    }
    let unique: BTreeSet<&String> = code.permissions.iter().collect();
    if unique.len() != code.permissions.len()
        || code.permissions.iter().any(|p| !PERMISSIONS.contains(&p.as_str()))
    {
        return Err("Code widgets can ask for audio, metrics, now playing and playback control only".into());
    }
    let keys: BTreeSet<&String> = code.fields.iter().map(|f| &f.key).collect();
    if code.fields.len() > 24 || keys.len() != code.fields.len() {
        return Err("Code widgets can declare up to 24 settings with unique keys".into());
    }
    for f in &code.fields {
        let typed = match (f.kind.as_str(), &f.default_value) {
            ("number", Value::Number(n)) => n.as_f64().is_some_and(f64::is_finite),
            ("toggle", Value::Bool(_)) => true,
            ("color", Value::String(c)) => hex_color(c),
            ("text", Value::String(t)) => t.len() <= 500,
            ("select", Value::String(o)) => f.options.contains(o),
            // Packages can only default to a font everyone has.
            ("font", Value::String(name)) => BUILTIN_FONTS.contains(&name.as_str()),
            _ => false,
        };
        let ok = field_key(&f.key)
            && !f.label.trim().is_empty()
            && f.label.chars().count() <= 40
            && FIELD_TYPES.contains(&f.kind.as_str())
            && typed
            && [f.min, f.max, f.step].iter().flatten().all(|v| v.is_finite())
            && f.min.zip(f.max).is_none_or(|(a, b)| a <= b)
            && f.options.len() <= 20
            && f.options.iter().all(|o| !o.is_empty() && o.chars().count() <= 40);
        if !ok {
            return Err(format!("The setting \"{}\" is invalid", f.key));
        }
    }
    Ok(())
}
pub fn validate_settings(s: &Settings) -> Result<(), String> {
    let expected = Settings::default();
    let mut used = BTreeSet::new();
    if s.shortcuts.len() != expected.shortcuts.len() {
        return Err("Invalid shortcut list".into());
    }
    for (key, binding) in &s.shortcuts {
        if !expected.shortcuts.contains_key(key)
            || binding.len() > 50
            || (!binding.is_empty()
                && (!binding.contains('+') || !used.insert(binding.to_lowercase())))
        {
            return Err("Shortcuts must be unique and include a modifier".into());
        }
    }
    let device = s.audio_output.as_str();
    if device.trim().is_empty()
        || device.chars().count() > 200
        || device.chars().any(char::is_control)
    {
        return Err("Choose a playback device from the list".into());
    }
    let url = s.catalog_url.as_str();
    if url.len() > 300
        || url.chars().any(char::is_whitespace)
        || !(url.is_empty()
            || url.starts_with("https://")
            || url.starts_with("http://localhost")
            || url.starts_with("http://127.0.0.1"))
    {
        return Err("The catalog address must start with https://".into());
    }
    Ok(())
}
pub fn validate_config(c: &Config) -> bool {
    (1..=SCHEMA_VERSION).contains(&c.schema_version)
        && c.widgets.len() <= 64
        && c.widgets
            .iter()
            .all(|(id, w)| id == &w.id && validate(w).is_ok())
        && c.fonts
            .iter()
            .all(|f| safe_id(&f.id) && f.id == f.family && f.name.len() <= 120)
        && validate_settings(&c.settings).is_ok()
        && c.setups.len() <= MAX_SETUPS
        && c.setups.iter().all(|s| validate_setup(s).is_ok())
}
pub fn merge(target: &mut Value, patch: Value) {
    if let (Some(t), Some(p)) = (target.as_object_mut(), patch.as_object()) {
        for (k, v) in p {
            if let Some(old) = t.get_mut(k) {
                merge(old, v.clone());
            } else {
                t.insert(k.clone(), v.clone());
            }
        }
    } else {
        *target = patch;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn defaults_valid() {
        assert!(validate_config(&defaults()));
    }
    #[test]
    fn arbitrary_instances_and_empty_library_valid() {
        let mut c = defaults();
        let mut w = c.widgets["clock"].clone();
        w.id = "clock-2".into();
        c.widgets.insert(w.id.clone(), w);
        assert!(validate_config(&c));
        c.widgets.clear();
        assert!(validate_config(&c));
    }
    #[test]
    fn bad_properties_rejected() {
        let mut w = defaults().widgets["clock"].clone();
        w.appearance.border_width = 9.0;
        assert!(validate(&w).is_err());
        w.appearance.border_width = 0.0;
        w.appearance.background = "#zzzzzz".into();
        assert!(validate(&w).is_err());
        let mut w = defaults().widgets["system"].clone();
        w.metrics = vec!["cpu".into(), "cpu".into()];
        assert!(validate(&w).is_err());
        w.metrics = vec!["gpu".into()];
        assert!(validate(&w).is_err());
        w.metrics = vec![];
        assert!(validate(&w).is_err());
    }
    #[test]
    fn v1_adds_borderless_defaults() {
        let mut v = serde_json::to_value(defaults()).unwrap();
        v["schemaVersion"] = 1.into();
        v.as_object_mut().unwrap().remove("fonts");
        v.as_object_mut().unwrap().remove("settings");
        v["widgets"]["clock"]["appearance"]
            .as_object_mut()
            .unwrap()
            .remove("borderWidth");
        let c: Config = serde_json::from_value(v).unwrap();
        assert!(validate_config(&c));
        assert_eq!(c.widgets["clock"].appearance.border_width, 0.0);
    }
    #[test]
    fn v2_blur_flag_becomes_acrylic_mode() {
        let mut v = serde_json::to_value(defaults()).unwrap();
        v["schemaVersion"] = 2.into();
        let w = v["widgets"]["clock"].as_object_mut().unwrap();
        for key in ["dateFormat", "leadingZero", "metrics", "meterStyle", "source"] {
            w.remove(key);
        }
        let a = w["appearance"].as_object_mut().unwrap();
        for key in ["blurMode", "padding", "mutedOpacity", "textShadow", "markers"] {
            a.remove(key);
        }
        a.insert("blur".into(), true.into());
        v["widgets"]["system"]["appearance"]["blur"] = false.into();
        v["widgets"]["system"]["appearance"]
            .as_object_mut()
            .unwrap()
            .remove("blurMode");
        v["settings"].as_object_mut().unwrap().remove("catalogUrl");
        v["settings"].as_object_mut().unwrap().remove("audioOutput");
        v["settings"].as_object_mut().unwrap().remove("autoUpdate");
        migrate_config_value(&mut v);
        let c: Config = serde_json::from_value(v).unwrap();
        assert!(validate_config(&c));
        assert_eq!(c.widgets["clock"].appearance.blur_mode, "acrylic");
        assert_eq!(c.widgets["system"].appearance.blur_mode, "off");
        assert_eq!(c.widgets["clock"].metrics, vec!["cpu", "memory"]);
        assert_eq!(c.widgets["clock"].source, "builtin:clock");
        assert_eq!(c.settings.audio_output, "default");
        assert!(c.settings.auto_update, "updates are on for upgraded profiles");
        let mut v = serde_json::to_value(defaults()).unwrap();
        let w = v["widgets"]["system"].as_object_mut().unwrap();
        w.remove("source");
        w.insert("author".into(), "".into());
        migrate_config_value(&mut v);
        assert_eq!(v["widgets"]["system"]["source"], "builtin:system");
    }
    #[test]
    fn package_options_apply_and_unknown_options_fail() {
        let pkg = parse_package(serde_json::json!({
            "format": "still-widget", "version": 1, "kind": "system",
            "name": "Rings", "author": "A", "description": "",
            "width": 300, "height": 140,
            "appearance": { "blur": true },
            "options": { "metrics": ["cpu", "disk"], "meterStyle": "rings" }
        }))
        .unwrap();
        let w = make_widget(pkg, "system-1".into(), "catalog:rings".into()).unwrap();
        assert!(validate(&w).is_ok());
        assert_eq!(w.meter_style, "rings");
        assert_eq!(w.appearance.blur_mode, "acrylic");
        assert_eq!((w.width, w.height), (300.0, 140.0));
        let pkg = parse_package(serde_json::json!({
            "format": "still-widget", "version": 1, "kind": "clock",
            "name": "X", "author": "A", "description": "",
            "options": { "x": 9000 }
        }))
        .unwrap();
        assert!(make_widget(pkg, "clock-1".into(), String::new()).is_err());
    }
    #[test]
    fn conflicts_rejected() {
        let mut s = Settings::default();
        s.shortcuts.insert("market".into(), "Ctrl+1".into());
        assert!(validate_settings(&s).is_err());
        let mut s = Settings::default();
        s.catalog_url = "ftp://example.com/index.json".into();
        assert!(validate_settings(&s).is_err());
        s.catalog_url = "https://raw.githubusercontent.com/a/b/main/index.json".into();
        assert!(validate_settings(&s).is_ok());
        s.audio_output = "Headphones (2- Arctis 7P+)".into();
        assert!(validate_settings(&s).is_ok());
        let long = "x".repeat(201);
        for bad in ["", long.as_str(), "line\nbreak"] {
            s.audio_output = bad.into();
            assert!(validate_settings(&s).is_err(), "{bad:?} should be rejected");
        }
    }
    #[test]
    fn setups_validate_and_fall_back_to_installed_fonts() {
        let mut c = defaults();
        let mut w = c.widgets.values().next().unwrap().clone();
        w.appearance.font = "font-gone".into();
        fix_fonts(&c, &mut w);
        assert_eq!(w.appearance.font, "Manrope");
        let s = Setup { id: "setup-1".into(), name: "Evening".into(), saved: 0, widgets: vec![w.clone()] };
        assert!(validate_setup(&s).is_ok());
        assert!(validate_setup(&Setup { name: "  ".into(), ..s.clone() }).is_err());
        assert!(validate_setup(&Setup { widgets: vec![w.clone(), w.clone()], ..s.clone() }).is_err());
        assert!(validate_setup(&Setup { widgets: vec![], ..s.clone() }).is_err());
        c.setups.push(s);
        assert!(validate_config(&c));
    }
    #[test]
    fn code_packages_validate_fields_and_permissions() {
        let pkg = parse_package(serde_json::json!({
            "format": "still-widget", "version": 1, "kind": "code",
            "name": "Bars", "author": "A", "description": "",
            "code": {
                "html": "<canvas></canvas>", "js": "still.on(\"audio\", () => {})",
                "permissions": ["audio", "media", "playback"],
                "fields": [
                    { "key": "count", "label": "Bars", "type": "number", "default": 32, "min": 8, "max": 64 },
                    { "key": "shape", "label": "Shape", "type": "select", "default": "round", "options": ["round", "square"] },
                    { "key": "face", "label": "Font", "type": "font", "default": "DM Sans" }
                ]
            }
        }))
        .unwrap();
        let mut w = make_widget(pkg, "code-1".into(), String::new()).unwrap();
        assert!(validate(&w).is_ok());
        w.values.insert("count".into(), 40.into());
        assert!(validate(&w).is_ok());
        w.values.insert("count".into(), serde_json::json!({ "nested": true }));
        assert!(validate(&w).is_err());
        w.values.clear();
        w.code.permissions.push("network".into());
        assert!(validate(&w).is_err());
        w.code.permissions.pop();
        w.code.fields[1].default_value = "triangle".into();
        assert!(validate(&w).is_err());
        w.code.fields[1].default_value = "round".into();
        // A package can't default to a font only its author imported.
        w.code.fields[2].default_value = "font-123".into();
        assert!(validate(&w).is_err());
        w.code.fields[2].default_value = "Manrope".into();
        // But a user can pick one.
        w.values.insert("face".into(), "font-123".into());
        assert!(validate(&w).is_ok());
        w.values.clear();
        w.code.js = "x".repeat(MAX_CODE_BYTES + 1);
        assert!(validate(&w).is_err());
        w.code = Code::default();
        assert!(validate(&w).is_err(), "an empty code widget is rejected");
    }
    #[test]
    fn executable_package_blocks_rejected() {
        let mut w = defaults().widgets["clock"].clone();
        w.kind = "custom".into();
        w.blocks.push(Block {
            kind: "script".into(),
            text: "alert(1)".into(),
            size: 18.0,
        });
        assert!(validate(&w).is_err());
    }
}
