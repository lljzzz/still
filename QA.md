# Testing Still

There are four layers of tests. The first two run anywhere; the last two need Windows.

**Unit tests.** `npm test` covers the widget format: config upgrades from older versions, package options, exports, metric formatting and drag/resize limits. `cargo test --manifest-path src-tauri/Cargo.toml` covers validation, migration, code widget rules, and the audio analysis (a 1 kHz test tone has to land in the right frequency band).

**Browser tests.** Start `npm run dev`, then run `node tests/hub.mjs`. It clicks through the manager in Edge: editing appearance, every meter style, the Market, importing a package, writing a code widget, breaking it on purpose to check the error message, and keyboard shortcuts. It saves screenshots to `qa/` as it goes. The browser preview can't read your system, so in a dev build it gets made-up metrics and a fake beat for audio.

**Native tests.** These drive the real app. Build it, start `npm run dev` (the tests read the local catalog from it), then start a test copy:

```powershell
.\scripts\test-app.ps1               # empty profile
.\scripts\test-app.ps1 -CopyProfile  # a copy of your own widgets
```

The script gives the test copy its own settings and WebView2 folders, so it can't touch your real widgets and can run while your normal Still is open. It also refuses to start if an old test copy is still running, since that one keeps `still.exe` locked and holds the DevTools port. Then run one of:

- `node tests/native.mjs`: fonts, hiding seconds, importing a package, shortcuts, click-through recovery. Wants an empty profile.
- `node tests/native-v03.mjs`: config upgrade, real metrics, wallpaper blur, the Market and installing from the catalog.
- `node tests/native-code.mjs`: code widgets. It installs a "probe" widget that tries to reach the app, its parent window, storage, the network and the page outside it, and fails if any of that works. Then it installs Music bars, checks audio arrives, switches to a specific playback device and to one that isn't plugged in.

Quit the test copy from its tray icon between runs.

**Updates.** Release builds only talk to GitHub, so updates are tested with a debug build, which also accepts `STILL_UPDATE_URL` (a local `latest.json`) and `STILL_UPDATE_FORCE` (treat any version as newer, and act as if installed). Build with `node scripts/release.mjs`, serve a folder containing the installer and a `latest.json` that points at it, then start the debug build with both variables plus the ones `test-app.ps1` sets. Within a few seconds it should download, verify, run the installer and exit, and the installed Still should start again. Then flip one byte in the served installer and start it again: it must report a failed signature check and leave the installed copy alone. Careful: the first test really installs that build over your installed Still.

**Looking at it.** Some things only show up by eye, so before a release it's worth checking: switches line up, nothing in the editor scrolls that shouldn't, wallpaper blur lines up with the real wallpaper at a low strength (it should look like the widget isn't there), and a music widget moves when something's playing.

## Last run (0.5.0, 18 Nov 2026)

On Windows 11 with a 3440×1440 screen at 100% scale, everything above passed.

- Updates: the debug build found the local update, checked its signature, ran the installer and exited. The installed Still went from 0.4.1 to 0.5.0 and restarted on its own, keeping its profile. With one byte of the installer changed, the download was rejected ("didn't pass the signature check") and the installed copy wasn't touched.
- The sandbox probe couldn't call the app, read the parent page or storage, navigate, or fetch anything.
- Audio kept arriving after switching to a specific device and to one that doesn't exist; the missing device produced one message and Still fell back to the Windows default.

Not tested yet: monitors with different scaling, per-monitor wallpapers, slideshow wallpapers over time, sleep and resume, running for days, and macOS or Linux.
