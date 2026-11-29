# Testing Still

There are four layers of tests. The first two run anywhere; the last two need Windows.

**Unit tests.** `npm test` covers the widget format: config upgrades from older versions, package options, exports, metric formatting, drag/resize limits, snapping, and which fonts a setup needs and how they're renamed on import. `cargo test --manifest-path src-tauri/Cargo.toml` covers validation, migration, code widget rules, setups, the now-playing change detection and playback control input, and the audio analysis (a 1 kHz test tone has to land in the right frequency band).

**Browser tests.** Start `npm run dev`, then run `node tests/hub.mjs`. It clicks through the manager in Edge: editing appearance, every meter style, the Market, importing a package, writing a code widget, breaking it on purpose to check the error message, the Now playing and Day & time widgets with their controls and font settings, saving, switching, exporting and importing setups, and keyboard shortcuts. It saves screenshots to `qa/` as it goes. The browser preview can't read your system, so in a dev build it gets made-up metrics, a fake beat for audio and a pretend player with three songs.

**Native tests.** These drive the real app. Build it, start `npm run dev` (the tests read the local catalog from it), then start a test copy:

```powershell
.\scripts\test-app.ps1               # empty profile
.\scripts\test-app.ps1 -CopyProfile  # a copy of your own widgets
```

The script gives the test copy its own settings and WebView2 folders, so it can't touch your real widgets and can run while your normal Still is open. It also refuses to start if an old test copy is still running, since that one keeps `still.exe` locked and holds the DevTools port. Then run one of:

- `node tests/native.mjs`: fonts, hiding seconds, importing a package, shortcuts, click-through recovery. Wants an empty profile.
- `node tests/native-v03.mjs`: config upgrade, real metrics, wallpaper blur, the Market and installing from the catalog.
- `node tests/native-code.mjs`: code widgets. It installs a "probe" widget that tries to reach the app, its parent window, storage, the network and the page outside it, and fails if any of that works. Then it installs Music bars, checks audio arrives, switches to a specific playback device and to one that isn't plugged in.
- `node tests/native-media.mjs`: now playing and font settings. Play something first. It compares the Now playing widget with what Windows reports (through `tests/now-playing.ps1`), checks album art, imports a font and picks it straight away, makes sure a widget without Playback control can't control anything, then clicks the song on the desktop widget: **this pauses whatever you're playing for a second and resumes it.** It finishes with Lock position and right-clicking inside a locked widget. With nothing playing it checks that the widget hides instead.
- `node tests/native-setups.mjs`: snapping and setups. Wants an empty profile. It drags System monitor with the mouse to a few pixels off Clock & date and checks it lands exactly edge to edge with guide lines on both, that Alt drags freely, and that setups save, switch, keep positions, fall back when a font is missing, bring off-screen widgets into view and refuse bad input.

Quit the test copy from its tray icon between runs.

**Updates.** Release builds only talk to GitHub, so updates are tested with a debug build, which also accepts `STILL_UPDATE_URL` (a local `latest.json`) and `STILL_UPDATE_FORCE` (treat any version as newer, and act as if installed). Build with `node scripts/release.mjs`, serve a folder containing the installer and a `latest.json` that points at it, then start the debug build with both variables plus the ones `test-app.ps1` sets. Within a few seconds it should download, verify, run the installer and exit, and the installed Still should start again. Then flip one byte in the served installer and start it again: it must report a failed signature check and leave the installed copy alone. Careful: the first test really installs that build over your installed Still.

**Looking at it.** Some things only show up by eye, so before a release it's worth checking: switches line up, nothing in the editor scrolls that shouldn't, wallpaper blur lines up with the real wallpaper at a low strength (it should look like the widget isn't there), a music widget moves when something's playing, and widgets stay visible after Win+D and go back behind your apps when you click one.

## Last run (0.6.0, 29 Nov 2026)

On Windows 11 with a 3440×1440 screen at 100% scale, every automated test above passed.

- Show desktop: with apps covering the widgets, toggling the desktop brought every widget above it, and toggling back put them behind the apps again. Focusing the desktop without Show desktop didn't lift them.
- Now playing matched Windows for Spotify and for a video in Brave (including a title with an emoji), album art loaded, and clicking the song on a draggable desktop widget paused and resumed the same player while both were playing.
- A widget without Playback control was refused when it called the app directly.
- Snapping: a mouse drag ending 5 px right of and 3 px below another widget's corner landed exactly on its edge and top, with guide lines on both widgets.

Not tested yet: monitors with different scaling (snapping and setups work in physical pixels for this, but it hasn't been tried on real hardware), sharing a setup between two PCs, per-monitor wallpapers, slideshow wallpapers over time, sleep and resume, running for days, and macOS or Linux.

## 0.5.0 (18 Nov 2026)

- Updates: the debug build found the local update, checked its signature, ran the installer and exited. The installed Still went from 0.4.1 to 0.5.0 and restarted on its own, keeping its profile. With one byte of the installer changed, the download was rejected ("didn't pass the signature check") and the installed copy wasn't touched.
- The sandbox probe couldn't call the app, read the parent page or storage, navigate, or fetch anything.
- Audio kept arriving after switching to a specific device and to one that doesn't exist; the missing device produced one message and Still fell back to the Windows default.
