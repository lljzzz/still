# Changelog

## 0.5.0

- **Automatic updates.** The installed version of Still checks GitHub when it starts and every hour after that. New versions download in the background; if one turns up right after launch it installs straight away, otherwise it waits until you click Restart now or start Still again. You can turn this off in Settings → Updates, or check by hand there or from the tray icon.
- Every update is checked against a signing key before it's installed, so a tampered download is rejected.
- The standalone Still.exe can't replace itself, so it just tells you when a new version is out and links to the download. Use the installer if you want updates to happen on their own.

## 0.4.1

- **Pick which device music widgets listen to.** Settings has a new Audio capture section. If you play music through headphones, a virtual cable or something like Sonar while Windows' default is your speakers, choose that device and visualizers will react to it. The choice is remembered.
- "Windows default" now follows Windows. Switch outputs or plug in headphones and Still moves with you within a couple of seconds.
- If the device you picked is unplugged, Still listens to the Windows default until it comes back and tells you once, instead of showing the same error every few seconds.
- When a music widget is open in the editor and hasn't heard anything for a while, a small tip points you to the device setting. You can turn it off.
- `scripts/test-app.ps1` starts an isolated copy of the app for the native tests, so they don't trip over a copy of Still you already have open.

## 0.4.0

The big one: you can now write your own widgets.

- **Code widgets.** New widget opens a code editor (HTML, CSS, JavaScript and a Fields tab) with a live preview, error messages with line numbers, and Ctrl+S to save. Widgets you write can define their own settings, which show up as sliders, toggles, color pickers and dropdowns in the editor.
- **Music-reactive widgets.** Still can listen to whatever your PC is playing and hand widgets a loudness level, 48 frequency bands and a waveform about 30 times a second. Capture only runs while a visible widget actually wants it.
- **A sandbox for widget code.** Code widgets can't reach the network, your files, the rest of the app or each other. Audio and system stats are opt-in per widget, and Market tells you what a widget asks for before you install it.
- Three new widgets in the catalog to show what's possible: Music bars, Waveform and Analog clock.
- Market now points at the official catalog ([still-widgets](https://github.com/lljzzz/still-widgets)) out of the box. You can still swap in your own in Settings.
- Widgets you'd installed from the built-in list now show as installed in Market after upgrading.

## 0.3.0

- Fixed the toggle switches on My widgets cards sitting a few pixels too low. A text style for the cards was accidentally hitting the switch's dot too.
- Fixed the whole editor window scrolling. A hidden file picker was stretching the page past the bottom of the window.
- The preview no longer says "Widget preview" inside the preview. "Changes appear on your desktop instantly" moved under the heading.
- Removed the "LIVE" label from the system monitor and made its title optional.
- Blur you can actually adjust: wallpaper blur from 0 to 40 px, next to the existing Windows acrylic.
- More appearance options: padding, how faded secondary text is, text shadow, and the little accent dots.
- A new Content tab. Clocks got date formats and an option to drop the leading zero. The system monitor can show CPU, per-core load, memory, swap, disk, network and uptime in any order, as bars, rings, graphs or text. Text widgets let you add, remove and reorder blocks.
- Widgets can go as small as 120×60 and as big as 1600×1200.
- Previews show widgets at their real size so they match what ends up on your desktop.
- Market can load a widget catalog from GitHub, with search, filters and an "installed" state.
- Configs from 0.2 upgrade automatically. If you had blur switched on, you get Windows acrylic, which looks the same as before.

## 0.2.0

- Split the app into My widgets, Market and Settings.
- You can install more than one copy of a widget, remove widgets, and import `.still.json` packages.
- Font imports, text and background colors, borders, alignment, font weight, and wider ranges for scale and corner radius.
- Keyboard shortcuts you can change, and a choice of what closing the window does. Quit moved to Settings.
- Toned down the copy, and saving now shows a short "Changes saved" note instead of a permanent bar.
- Fixed the custom color button, the seconds animation overlapping itself, and a white frame that could show around transparent widgets.

## 0.1.0

First version: a splash screen, a clock and a CPU/RAM widget, an appearance editor, dragging and resizing on the desktop, and a right-click menu with click-through and always-on-top.
