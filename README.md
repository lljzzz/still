# still.

Desktop widgets for Windows. Clocks, system monitors, notes, music visualizers, and anything else you feel like writing yourself.

Think Rainmeter, but you change things with sliders instead of editing config files, and when the sliders run out you can open a code editor and build exactly the widget you want.

**[Download the latest release](https://github.com/lljzzz/still/releases/latest)** (Windows 10/11, needs the WebView2 runtime, which most PCs already have).

Use the installer (`Still-x.y.z-Setup.exe`) and Still keeps itself up to date. It checks when it starts and every hour, downloads new versions in the background, and installs them the next time it starts. You can turn that off in **Settings → Updates**. The standalone `Still.exe` works too, but it can only tell you when there's a new version.

## What you get

- **Widgets that live on your desktop.** Drag them anywhere and they snap to each other and to the edges of the screen (hold Alt to skip that). Resize from any edge, right-click for click-through, always-on-top, locking them in place or hiding. They stay put when you show the desktop.
- **Setups.** Save the widgets on your desktop, with their settings and positions, as a setup. Switch between setups in a click, or export one as a single file so someone else can load your whole desktop.
- **An editor for everything.** Colors, opacity, corner radius, padding, borders, fonts (bring your own TTF/OTF/WOFF), text shadow. Blur can follow your wallpaper at any strength from 0 to 40 px, or use Windows' acrylic.
- **Clocks and system monitors with real options.** Date formats, 12/24-hour, seconds. CPU, per-core load, memory, swap, disk, network and uptime, shown as bars, rings, graphs or plain text.
- **Your music on the desktop.** Widgets can show what's playing in Spotify, a browser or any other player, with album art and progress, and play, pause, skip or seek when you click them.
- **Code widgets.** Write HTML, CSS and JavaScript right in the app, with a live preview next to the editor. Your widget can react to the sound your PC is playing, show and control the current song, read system stats, and expose its own settings as sliders, toggles and font pickers.
- **A Market.** Browse and install widgets from the [community catalog](https://github.com/lljzzz/still-widgets), or import a `.still.json` file someone sent you.

## Making your own widget

In **My widgets**, hit **New widget**. You'll land in the code editor with a small starter that shows some text and a bar that moves with your music.

The `still` object is how your widget talks to the app:

```js
// Settings you define in the Fields tab show up here
still.values.text

// About 30 times a second while sound is playing (turn on Audio first)
still.on("audio", ({ level, peak, bands, wave }) => {
  // level and peak are 0–1, bands has 48 frequency bands, wave has 128 samples
});

// Once a second (turn on System metrics first)
still.on("metrics", (m) => console.log(m.cpu, m.usedMemory));

// What's playing, when it changes and every second while it plays (turn on Now playing)
still.on("media", (m) => {
  // null when nothing plays; otherwise title, artist, album, art (an image URL),
  // playing, position and duration in seconds, and canNext, canSeek and so on
});

// Play, pause, skip and seek (turn on Playback control)
button.addEventListener("click", () => still.player.toggle());

// When a setting, the theme or the size changes
still.on("values", render);
still.on("theme", render);
still.on("resize", render);
```

In CSS you can use `var(--accent)`, `var(--text)`, `var(--muted)` and `var(--font)`, which follow whatever the user picks in the Appearance tab. That way people can recolor your widget without touching the code.

The **Fields** tab is where you describe your widget's settings. Each one turns into a control in the editor:

```json
[
  { "key": "bars", "label": "Bars", "type": "number", "default": 32, "min": 8, "max": 64 },
  { "key": "mirror", "label": "Mirror", "type": "toggle", "default": false },
  { "key": "shape", "label": "Shape", "type": "select", "default": "Round", "options": ["Round", "Square"] }
]
```

Types are `number`, `toggle`, `color`, `text`, `select` and `font`. A font setting lets people pick any font that comes with Still or that they've imported; its value is a font name, so use it as `el.style.fontFamily = still.values.yourKey`.

Clicks reach your widget even though people can drag it around: a press that doesn't move counts as a click. Hover effects, scrolling and dragging inside the widget work once someone turns on **Lock position**.

If your visualizer doesn't move, check **Settings → Audio capture**. Still listens to one playback device, and it has to be the one your music actually plays through.

Errors show up under the preview with the line number from your JavaScript. Ctrl+S saves, and the widget on your desktop updates as soon as you do.

### What code widgets can't do

They run in a sandbox. No network, no files, no access to the rest of the app or your other widgets. The only things they get are the data above, and audio, system stats, what's playing and playback control only if the widget asks for them (the Market shows what each one asks for before you install it). That's what makes it reasonably safe to install widgets other people wrote.

## Sharing widgets

Open a widget, click **Export**, and you get a `.still.json` file. Send it to a friend, or add it to the [still-widgets](https://github.com/lljzzz/still-widgets) repo with a pull request so it shows up in everyone's Market. The steps are in that repo's README.

To share a whole desktop, export a setup from the **Setups** page. The `.still-setup.json` file holds every widget in it and the fonts you imported for them. Only share fonts whose license allows it.

## Building it yourself

You need Node.js 22+, Rust (MSVC toolchain), the Visual Studio C++ build tools and WebView2.

```powershell
npm ci
npm run desktop        # run the app with hot reload
npx tauri build        # build Still.exe and the installer
```

Tests:

```powershell
npm test                                          # TypeScript unit tests
cargo test --manifest-path src-tauri/Cargo.toml   # Rust unit tests
npm run dev                                       # then, in another terminal:
node tests/hub.mjs                                # drives the manager in a browser
```

`tests/native*.mjs` drive the real app through WebView2's DevTools port. Start a test copy with `.\scripts\test-app.ps1` first; `QA.md` has the details.

If you clone [still-widgets](https://github.com/lljzzz/still-widgets) into a `registry` folder here, the dev build's Market reads that instead of the published catalog, which is handy for testing new widgets. `npm run schema` regenerates the JSON schemas after you change the widget format.

### Releasing

Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, add a section for it to `CHANGELOG.md`, commit and push. Then:

```powershell
node scripts/release.mjs            # build and sign into ./release, to check first
node scripts/release.mjs --publish  # same, then create the GitHub release
```

The script signs the installer with the key in `%USERPROFILE%\.tauri\still-updater.key` and uploads a `latest.json` next to it. That file is what installed copies read to find updates, and they refuse anything that isn't signed with that key. **Back the key up.** If it's lost, existing installs can't be updated anymore and people would have to reinstall by hand. Never commit it.

### Where things are

| Path | What's in it |
| --- | --- |
| `src-tauri/src/main.rs` | Windows, tray, commands, saving, the metrics sampler |
| `src-tauri/src/model.rs` | The widget format, validation and config migration |
| `src-tauri/src/audio.rs` | Loopback audio capture and the spectrum analysis |
| `src-tauri/src/wallpaper.rs` | Reads your wallpaper for the adjustable blur |
| `src-tauri/src/surface.rs` | Acrylic and rounded window corners |
| `src-tauri/src/desktop.rs` | Keeps widgets on the desktop, and up during Show desktop |
| `src-tauri/src/media.rs` | Now playing and playback control through Windows' media controls |
| `src-tauri/src/updates.rs` | Update checks, downloads and installing |
| `src/Hub.tsx`, `Inspector.tsx`, `Market.tsx`, `Setups.tsx`, `Settings.tsx` | The manager window |
| `src/gestures.ts`, `src/geometry.ts` | Dragging, resizing and snapping on the desktop |
| `src/CodeStudio.tsx`, `src/code.ts` | The code editor and the sandbox runtime |
| `src/widgets.tsx` | How every widget type is drawn |
| `schema/` | JSON schemas for the config and for `.still.json` packages |

Settings are saved in `%APPDATA%\studio.still.desktop\widgets.json`. Older configs are upgraded automatically, and a backup of the old file is kept next to it.

## Known gaps

Windows only for now; macOS and Linux haven't been tried. Wallpaper blur assumes the same wallpaper on every monitor. Setups aren't in the Market yet, so for now you share them as files. The builds aren't code-signed yet, so Windows SmartScreen will warn you the first time you run one.

## License

[MIT](LICENSE).
