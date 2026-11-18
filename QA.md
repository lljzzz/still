# Testing Still

There are four layers of tests. The first two run anywhere; the last two need Windows.

**Unit tests.** `npm test` covers the widget format: config upgrades from older versions, package options, exports, metric formatting and drag/resize limits. `cargo test --manifest-path src-tauri/Cargo.toml` covers validation, migration, code widget rules, and the audio analysis (a 1 kHz test tone has to land in the right frequency band).

**Browser tests.** Start `npm run dev`, then run `node tests/hub.mjs`. It clicks through the manager in Edge: editing appearance, every meter style, the Market, importing a package, writing a code widget, breaking it on purpose to check the error message, and keyboard shortcuts. It saves screenshots to `qa/` as it goes. The browser preview can't read your system, so in a dev build it gets made-up metrics and a fake beat for audio.

**Native tests.** These drive the real app. Start it with a throwaway profile and DevTools turned on:

```powershell
$env:STILL_DATA_DIR = "$env:TEMP\still-test"
$env:WEBVIEW2_USER_DATA_FOLDER = "$env:TEMP\still-test-webview"
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9223"
.\src-tauri\target\release\still.exe
```

Then run one of:

- `node tests/native.mjs`: fonts, hiding seconds, importing a package, shortcuts, click-through recovery. Wants a fresh profile.
- `node tests/native-v03.mjs`: config upgrade, real metrics, wallpaper blur, the Market and installing from the catalog.
- `node tests/native-code.mjs`: code widgets. It installs a "probe" widget that tries to reach the app, its parent window, storage, the network and the page outside it, and fails if any of that works. Then it installs Music bars and checks audio frames arrive.

`WEBVIEW2_USER_DATA_FOLDER` matters if you also have Still open normally: two copies can't share WebView2's data folder with different settings.

**Looking at it.** Some things only show up by eye, so before a release it's worth checking: switches line up, nothing in the editor scrolls that shouldn't, wallpaper blur lines up with the real wallpaper at a low strength (it should look like the widget isn't there), and a music widget moves when something's playing.

## Last run (0.4.0, 18 Nov 2026)

On Windows 11 with a 3440×1440 screen at 100% scale, everything above passed. Highlights:

- The sandbox probe couldn't call the app (the call never got an answer, and an attempt to rename the widget didn't stick), couldn't read the parent page or storage, couldn't navigate, and couldn't fetch anything.
- With a quiet test tone playing, audio arrived at about 29 frames a second and the loudest bands were around the tone's 110 Hz.
- At 3 px, wallpaper blur lined up with the branches in the actual wallpaper.

Not tested yet: monitors with different scaling, per-monitor wallpapers, slideshow wallpapers over time, sleep and resume, running for days, and macOS or Linux.
