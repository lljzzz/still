//! Automatic updates from GitHub releases.
//!
//! Still checks shortly after it starts and then every hour. Installed copies
//! download new versions in the background; every download is checked against
//! the signing key in tauri.conf.json before it's used. An update found right
//! after startup installs straight away (the installer restarts Still); one
//! found later waits for "Restart to update" or the next start. The standalone
//! Still.exe can't replace itself, so it only says that a new version is out.
use serde::Serialize;
use std::{
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const FIRST_CHECK: Duration = Duration::from_secs(4);
const CHECK_EVERY: Duration = Duration::from_secs(60 * 60);
/// Updates found this soon after launch install right away.
const STARTUP_WINDOW: Duration = Duration::from_secs(60);
pub const RELEASES_URL: &str = "https://github.com/lljzzz/still/releases/latest";

#[derive(Clone, Serialize, Default, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    /// idle, checking, current, downloading, ready, available or error.
    pub state: String,
    pub current: String,
    /// The newer version, when there is one.
    pub version: Option<String>,
    pub notes: Option<String>,
    /// False for the standalone Still.exe, which can't update itself.
    pub installed: bool,
    pub error: Option<String>,
    /// When the last check finished, in milliseconds since 1970.
    pub checked_at: Option<u64>,
}

pub struct Updates {
    status: Mutex<UpdateStatus>,
    /// A verified download waiting to be installed.
    pending: Mutex<Option<(Update, Vec<u8>)>>,
    busy: tauri::async_runtime::Mutex<()>,
    started: Instant,
}

impl Updates {
    pub fn new(app: &AppHandle) -> Self {
        Self {
            status: Mutex::new(UpdateStatus {
                state: "idle".into(),
                current: app.package_info().version.to_string(),
                installed: is_installed(),
                ..Default::default()
            }),
            pending: Mutex::new(None),
            busy: tauri::async_runtime::Mutex::new(()),
            started: Instant::now(),
        }
    }
    pub fn status(&self) -> UpdateStatus {
        self.status.lock().unwrap().clone()
    }
}

/// The installer puts uninstall.exe next to still.exe; the standalone exe has none.
fn is_installed() -> bool {
    // Lets a debug build exercise the full download-and-install path in tests.
    if cfg!(debug_assertions) && std::env::var("STILL_UPDATE_FORCE").is_ok() {
        return true;
    }
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join("uninstall.exe").is_file()))
        .unwrap_or(false)
}

fn set(app: &AppHandle, change: impl FnOnce(&mut UpdateStatus)) -> UpdateStatus {
    let updates = app.state::<Updates>();
    let status = {
        let mut s = updates.status.lock().unwrap();
        change(&mut s);
        s.clone()
    };
    let _ = app.emit("update-status", &status);
    status
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn updater(app: &AppHandle, before_exit: fn(&AppHandle)) -> tauri_plugin_updater::Result<tauri_plugin_updater::Updater> {
    let handle = app.clone();
    #[allow(unused_mut)]
    let mut builder = app
        .updater_builder()
        .timeout(Duration::from_secs(30))
        .on_before_exit(move || before_exit(&handle));
    // Debug builds can point at a local test feed. Release builds ignore these.
    #[cfg(debug_assertions)]
    {
        if let Some(url) = std::env::var("STILL_UPDATE_URL").ok().and_then(|u| u.parse().ok()) {
            builder = builder.endpoints(vec![url])?;
        }
        if std::env::var("STILL_UPDATE_FORCE").is_ok() {
            builder = builder.version_comparator(|_, _| true);
        }
    }
    builder.build()
}

/// Checks for an update and, for installed copies with automatic updates on,
/// downloads it. Returns the resulting status.
pub async fn check(app: AppHandle, automatic: bool, manual: bool, before_exit: fn(&AppHandle)) -> UpdateStatus {
    let updates = app.state::<Updates>();
    let Ok(_guard) = updates.busy.try_lock() else {
        return updates.status();
    };
    if updates.pending.lock().unwrap().is_some() {
        return updates.status();
    }
    set(&app, |s| {
        s.state = "checking".into();
        s.error = None;
    });
    let found = match updater(&app, before_exit) {
        Ok(u) => u.check().await,
        Err(e) => Err(e),
    };
    let update = match found {
        Ok(Some(update)) => update,
        Ok(None) => {
            return set(&app, |s| {
                s.state = "current".into();
                s.version = None;
                s.notes = None;
                s.checked_at = Some(now_ms());
            })
        }
        Err(error) => {
            return set(&app, |s| {
                s.state = "error".into();
                s.error = Some(friendly(&error.to_string()));
                s.checked_at = Some(now_ms());
            })
        }
    };
    let installed = updates.status().installed;
    set(&app, |s| {
        s.version = Some(update.version.clone());
        s.notes = update.body.clone();
        s.checked_at = Some(now_ms());
        s.state = if installed && (automatic || manual) { "downloading" } else { "available" }.into();
    });
    if !installed || !(automatic || manual) {
        return updates.status();
    }
    match update.download(|_, _| {}, || {}).await {
        Ok(bytes) => {
            // Right after launch nobody is in the middle of anything: install now.
            if automatic && !manual && updates.started.elapsed() < STARTUP_WINDOW {
                if let Err(error) = update.install(&bytes) {
                    *updates.pending.lock().unwrap() = Some((update, bytes));
                    return set(&app, |s| {
                        s.state = "ready".into();
                        s.error = Some(friendly(&error.to_string()));
                    });
                }
            }
            *updates.pending.lock().unwrap() = Some((update, bytes));
            set(&app, |s| s.state = "ready".into())
        }
        Err(error) => set(&app, |s| {
            s.state = "error".into();
            s.error = Some(friendly(&error.to_string()));
        }),
    }
}

/// Installs the downloaded update. The installer closes Still and starts it again.
pub fn install(app: &AppHandle) -> Result<(), String> {
    let updates = app.state::<Updates>();
    let pending = updates.pending.lock().unwrap().take();
    let Some((update, bytes)) = pending else {
        return Err("There's no downloaded update to install yet.".into());
    };
    update.install(&bytes).map_err(|e| {
        let message = friendly(&e.to_string());
        *updates.pending.lock().unwrap() = Some((update, bytes));
        message
    })
}

/// Checks soon after launch, then every hour while automatic updates are on.
pub fn spawn(app: AppHandle, automatic: fn(&AppHandle) -> bool, before_exit: fn(&AppHandle)) {
    tauri::async_runtime::spawn(async move {
        tokio_sleep(FIRST_CHECK).await;
        loop {
            if automatic(&app) {
                check(app.clone(), true, false, before_exit).await;
            }
            tokio_sleep(CHECK_EVERY).await;
        }
    });
}

async fn tokio_sleep(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}

fn friendly(error: &str) -> String {
    if error.contains("dns") || error.contains("connect") || error.contains("timed out") {
        "Couldn't reach GitHub. Still will try again later.".into()
    } else if error.contains("release JSON") {
        "GitHub didn't have update information yet. Still will try again later.".into()
    } else if error.to_lowercase().contains("signature") {
        "The update didn't pass the signature check, so it wasn't installed.".into()
    } else {
        format!("The update check failed: {error}")
    }
}
