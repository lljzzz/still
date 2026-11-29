//! Reads what's playing from Windows' media controls, the panel that shows up
//! next to the volume flyout. Spotify, browsers and most music apps report to
//! it. Like audio capture, this only runs while a widget asks for it.
use serde::Serialize;
use std::{
    collections::BTreeMap,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager};

/// Which webviews currently want now playing, keyed by label.
#[derive(Default)]
pub struct MediaDemand(pub Mutex<BTreeMap<String, bool>>);

/// The last thing read, sent to widgets that subscribe later.
#[derive(Default)]
pub struct LatestMedia(pub Mutex<Option<Media>>);

#[derive(Clone, Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Media {
    pub title: String,
    pub artist: String,
    pub album: String,
    /// The app playing it, like "Spotify".
    pub app: String,
    pub playing: bool,
    /// Seconds into the track at `updated_at`.
    pub position: f64,
    /// Length of the track in seconds, or 0 when the app doesn't say.
    pub duration: f64,
    /// When `position` was true, in Unix milliseconds.
    pub updated_at: f64,
    /// Album art as a data URL, or empty.
    pub art: String,
    /// Which controls the app accepts right now.
    pub can_play_pause: bool,
    pub can_next: bool,
    pub can_previous: bool,
    pub can_seek: bool,
}

/// Things a widget can ask the playing app to do.
pub const ACTIONS: [&str; 6] = ["toggle", "play", "pause", "next", "previous", "seek"];

/// Set after a control so the change shows up right away instead of at the
/// next regular read.
static POKED: AtomicBool = AtomicBool::new(false);

/// Asks the app that's playing to play, pause, skip or seek. `position` is
/// in seconds and only used by "seek". Returns whether the app accepted.
pub fn control(action: &str, position: Option<f64>) -> Result<bool, String> {
    if !ACTIONS.contains(&action) {
        return Err(format!("Unknown media action \"{action}\""));
    }
    let seek = match (action, position) {
        ("seek", Some(p)) if p.is_finite() && p >= 0.0 => Some(p),
        ("seek", _) => return Err("Seeking needs a position in seconds".into()),
        _ => None,
    };
    let accepted = imp::control(action, seek).map_err(|e| e.to_string())?;
    POKED.store(true, Ordering::SeqCst);
    Ok(accepted)
}

const POLL: Duration = Duration::from_millis(700);
const IDLE: Duration = Duration::from_millis(400);
const QUICK: Duration = Duration::from_millis(100);

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

/// Whether `next` is worth sending, given what widgets last got. Playing
/// tracks move on their own, so only a jump (a seek) counts as a change.
pub fn changed(last: Option<&Media>, next: Option<&Media>) -> bool {
    match (last, next) {
        (None, None) => false,
        (Some(a), Some(b)) => {
            let controls = |m: &Media| (m.can_play_pause, m.can_next, m.can_previous, m.can_seek);
            if (&a.title, &a.artist, &a.album, &a.app, a.playing, &a.art)
                != (&b.title, &b.artist, &b.album, &b.app, b.playing, &b.art)
                || controls(a) != controls(b)
                || (a.duration - b.duration).abs() > 0.5
            {
                return true;
            }
            // Without a length the app isn't reporting positions at all.
            if b.duration <= 0.0 {
                return false;
            }
            let elapsed = if a.playing { (b.updated_at - a.updated_at) / 1000.0 } else { 0.0 };
            (a.position + elapsed - b.position).abs() > 1.5
        }
        _ => true,
    }
}

/// A readable name for the app behind a media session.
pub fn app_name(id: &str) -> String {
    let lower = id.to_lowercase();
    for (needle, name) in [
        ("spotify", "Spotify"),
        ("msedge", "Edge"),
        ("chrome", "Chrome"),
        ("firefox", "Firefox"),
        ("308046b0af4a39cb", "Firefox"),
        ("opera", "Opera"),
        ("brave", "Brave"),
        ("zunemusic", "Media Player"),
        ("vlc", "VLC"),
        ("foobar", "foobar2000"),
        ("tidal", "TIDAL"),
        ("deezer", "Deezer"),
        ("applemusic", "Apple Music"),
        ("itunes", "iTunes"),
    ] {
        if lower.contains(needle) {
            return name.into();
        }
    }
    let name = id.rsplit(['!', '\\', '/']).next().unwrap_or(id);
    let name = name.strip_suffix(".exe").or_else(|| name.strip_suffix(".EXE")).unwrap_or(name);
    name.to_string()
}

pub fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16
            | (*chunk.get(1).unwrap_or(&0) as u32) << 8
            | *chunk.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(TABLE[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

pub fn spawn<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    wanted: impl Fn(&tauri::AppHandle<R>) -> bool + Send + 'static,
) {
    std::thread::spawn(move || {
        let mut reader = imp::Reader::default();
        let mut was_wanted = false;
        let mut reported = String::new();
        // Apps take a moment to report a change, so look often for a bit
        // after a widget presses a button.
        let mut quick_until = Instant::now();
        loop {
            if !wanted(&app) {
                if was_wanted {
                    reader = imp::Reader::default();
                    *app.state::<LatestMedia>().0.lock().unwrap() = None;
                }
                was_wanted = false;
                std::thread::sleep(IDLE);
                continue;
            }
            let (next, problem) = match reader.read() {
                Ok(media) => (media, String::new()),
                Err(error) => (None, format!("Now playing is unavailable: {error}")),
            };
            if problem != reported {
                if !problem.is_empty() {
                    let _ = app.emit("engine-error", &problem);
                }
                reported = problem;
            }
            let send = {
                let state = app.state::<LatestMedia>();
                let mut latest = state.0.lock().unwrap();
                let send = !was_wanted || changed(latest.as_ref(), next.as_ref());
                if send {
                    *latest = next.clone();
                }
                send
            };
            if send {
                let _ = app.emit("media", &next);
            }
            was_wanted = true;
            let wait = Instant::now() + POLL;
            while Instant::now() < wait {
                if POKED.swap(false, Ordering::SeqCst) {
                    quick_until = Instant::now() + Duration::from_millis(1500);
                }
                if Instant::now() < quick_until {
                    std::thread::sleep(QUICK);
                    break;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
    });
}

#[cfg(windows)]
mod imp {
    use super::{app_name, base64, now_ms, Media};
    use std::{
        sync::Mutex,
        time::{Duration, Instant},
    };
    use windows::{
        Media::Control::{
            GlobalSystemMediaTransportControlsSession as Session,
            GlobalSystemMediaTransportControlsSessionManager as Manager,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
        },
        Storage::Streams::{DataReader, IRandomAccessStreamReference},
    };

    /// How long a paused player stays on the widget while another one plays,
    /// so clicking pause and then play again reaches the same player.
    const PAUSED_GRACE: Duration = Duration::from_secs(8);
    /// The app id of the player widgets are showing; controls go to it.
    static SHOWN: Mutex<String> = Mutex::new(String::new());

    /// 100 ns ticks between 1601 (Windows time) and 1970 (Unix time).
    const EPOCH_TICKS: i64 = 116_444_736_000_000_000;
    const MAX_ART: u64 = 4 * 1024 * 1024;

    #[derive(Default)]
    pub struct Reader {
        manager: Option<Manager>,
        /// Title, artist and album the art belongs to.
        art_for: (String, String, String),
        art: String,
        /// Apps often add the art a moment after the track changes.
        art_tries: u32,
        /// App id of the player being shown, and since when it's been paused.
        shown: String,
        paused_since: Option<Instant>,
    }

    impl Reader {
        /// Windows calls whichever player changed last "current", so pausing
        /// one makes another one current right away. Widgets stay with the
        /// player they show instead, and move on only once it has been
        /// paused for a while and something else is playing.
        fn pick(&mut self, manager: &Manager) -> windows::core::Result<Option<Session>> {
            let mut shown = None;
            let mut other = None;
            for session in manager.GetSessions()? {
                let id = session.SourceAppUserModelId()?.to_string();
                let playing = session.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing;
                if id == self.shown {
                    shown = Some((session, playing));
                } else if playing && other.is_none() {
                    other = Some(session);
                }
            }
            let pick = match shown {
                Some((session, true)) => {
                    self.paused_since = None;
                    Some(session)
                }
                Some((session, false)) => {
                    let since = *self.paused_since.get_or_insert_with(Instant::now);
                    match other {
                        Some(o) if since.elapsed() >= PAUSED_GRACE => Some(o),
                        _ => Some(session),
                    }
                }
                None => manager.GetCurrentSession().ok().or(other),
            };
            let id = match &pick {
                Some(session) => session.SourceAppUserModelId()?.to_string(),
                None => String::new(),
            };
            if id != self.shown {
                self.shown = id;
                self.paused_since = None;
            }
            *SHOWN.lock().unwrap() = self.shown.clone();
            Ok(pick)
        }

        pub fn read(&mut self) -> windows::core::Result<Option<Media>> {
            if self.manager.is_none() {
                self.manager = Some(Manager::RequestAsync()?.join()?);
            }
            let manager = self.manager.clone().unwrap();
            let Some(session) = self.pick(&manager)? else {
                return Ok(None);
            };
            let props = session.TryGetMediaPropertiesAsync()?.join()?;
            let title = props.Title()?.to_string();
            if title.is_empty() {
                return Ok(None);
            }
            let artist = props.Artist()?.to_string();
            let album = props.AlbumTitle()?.to_string();
            let info = session.GetPlaybackInfo()?;
            let playing = info.PlaybackStatus()? == Status::Playing;
            let controls = info.Controls()?;
            let timeline = session.GetTimelineProperties()?;
            let start = timeline.StartTime()?.Duration;
            let end = timeline.EndTime()?.Duration;
            let duration = ((end - start).max(0) as f64) / 1e7;
            let mut position = ((timeline.Position()?.Duration - start).max(0) as f64) / 1e7;
            let now = now_ms();
            let updated = timeline.LastUpdatedTime()?.UniversalTime;
            // Apps only report the position now and then, so add the time since.
            if playing && updated > EPOCH_TICKS {
                let then = (updated - EPOCH_TICKS) as f64 / 10_000.0;
                position += ((now - then) / 1000.0).max(0.0);
            }
            if duration > 0.0 {
                position = position.min(duration);
            }
            let key = (title.clone(), artist.clone(), album.clone());
            if key != self.art_for {
                self.art_for = key;
                self.art.clear();
                self.art_tries = 0;
            }
            if self.art.is_empty() && self.art_tries < 8 {
                self.art_tries += 1;
                self.art = props.Thumbnail().ok().and_then(|t| art(&t).ok()).unwrap_or_default();
            }
            Ok(Some(Media {
                title,
                artist,
                album,
                app: app_name(&session.SourceAppUserModelId()?.to_string()),
                playing,
                position,
                duration,
                updated_at: now,
                art: self.art.clone(),
                can_play_pause: controls.IsPlayPauseToggleEnabled()?
                    || controls.IsPlayEnabled()?
                    || controls.IsPauseEnabled()?,
                can_next: controls.IsNextEnabled()?,
                can_previous: controls.IsPreviousEnabled()?,
                can_seek: controls.IsPlaybackPositionEnabled()? && duration > 0.0,
            }))
        }
    }

    pub fn control(action: &str, seek: Option<f64>) -> windows::core::Result<bool> {
        let manager = Manager::RequestAsync()?.join()?;
        // The player the widget shows, not whichever Windows thinks is current.
        let shown = SHOWN.lock().unwrap().clone();
        let session = manager
            .GetSessions()?
            .into_iter()
            .find(|s| s.SourceAppUserModelId().is_ok_and(|id| id.to_string() == shown))
            .or_else(|| manager.GetCurrentSession().ok());
        let Some(session) = session else {
            return Ok(false);
        };
        let request = match action {
            "play" => session.TryPlayAsync()?,
            "pause" => session.TryPauseAsync()?,
            "next" => session.TrySkipNextAsync()?,
            "previous" => session.TrySkipPreviousAsync()?,
            "seek" => {
                let start = session.GetTimelineProperties()?.StartTime()?.Duration;
                let ticks = (seek.unwrap_or(0.0) * 1e7) as i64;
                session.TryChangePlaybackPositionAsync(start + ticks)?
            }
            _ => session.TryTogglePlayPauseAsync()?,
        };
        request.join()
    }

    fn art(thumbnail: &IRandomAccessStreamReference) -> windows::core::Result<String> {
        let stream = thumbnail.OpenReadAsync()?.join()?;
        let size = stream.Size()?;
        if size == 0 || size > MAX_ART {
            return Ok(String::new());
        }
        let reader = DataReader::CreateDataReader(&stream)?;
        reader.LoadAsync(size as u32)?.join()?;
        let mut bytes = vec![0u8; size as usize];
        reader.ReadBytes(&mut bytes)?;
        let kind = stream.ContentType()?.to_string();
        let kind = if kind.starts_with("image/") { kind } else { "image/png".into() };
        Ok(format!("data:{kind};base64,{}", base64(&bytes)))
    }
}

#[cfg(not(windows))]
mod imp {
    #[derive(Default)]
    pub struct Reader;
    impl Reader {
        pub fn read(&mut self) -> Result<Option<super::Media>, String> {
            Ok(None)
        }
    }
    pub fn control(_action: &str, _seek: Option<f64>) -> Result<bool, String> {
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(position: f64, updated_at: f64, playing: bool) -> Media {
        Media {
            title: "Song".into(),
            artist: "Band".into(),
            playing,
            position,
            duration: 200.0,
            updated_at,
            ..Default::default()
        }
    }

    #[test]
    fn playing_on_its_own_is_not_a_change() {
        let a = track(10.0, 0.0, true);
        assert!(!changed(Some(&a), Some(&track(15.0, 5000.0, true))));
        // A seek is.
        assert!(changed(Some(&a), Some(&track(60.0, 5000.0, true))));
        // So is pausing, or a new song.
        assert!(changed(Some(&a), Some(&track(15.0, 5000.0, false))));
        let mut other = track(15.0, 5000.0, true);
        other.title = "Other".into();
        assert!(changed(Some(&a), Some(&other)));
        assert!(changed(Some(&a), None));
        assert!(!changed(None, None));
        // A paused track stays put.
        let paused = track(10.0, 0.0, false);
        assert!(!changed(Some(&paused), Some(&track(10.0, 9000.0, false))));
    }

    #[test]
    fn a_player_allowing_new_controls_is_a_change() {
        let a = track(10.0, 0.0, true);
        let mut b = track(10.5, 500.0, true);
        b.can_next = true;
        assert!(changed(Some(&a), Some(&b)));
    }

    #[test]
    fn bad_controls_never_reach_the_player() {
        assert!(control("explode", None).is_err());
        assert!(control("seek", None).is_err());
        assert!(control("seek", Some(f64::NAN)).is_err());
        assert!(control("seek", Some(-1.0)).is_err());
    }

    #[test]
    fn app_names_are_readable() {
        assert_eq!(app_name("Spotify.exe"), "Spotify");
        assert_eq!(app_name("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"), "Spotify");
        assert_eq!(app_name("MSEdge"), "Edge");
        assert_eq!(app_name("308046B0AF4A39CB"), "Firefox");
        assert_eq!(app_name("C:\\Apps\\Player.exe"), "Player");
    }

    #[test]
    fn base64_matches_the_standard() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }
}
