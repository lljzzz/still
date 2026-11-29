// Native checks for now playing and font settings. Start the test copy with
// scripts/test-app.ps1 and `npm run dev` (for the local catalog) first.
// Play something in Spotify or a browser to test real songs; with nothing
// playing it checks that the widget hides itself instead.
import { chromium, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
const out = process.env.QA_OUT ?? "qa/v0.6";
await fs.mkdir(out, { recursive: true });
const browser = await chromium.connectOverCDP("http://127.0.0.1:9223").catch(() => {
  console.error("Can't reach the test copy of Still. Start it with scripts/test-app.ps1 first.");
  process.exit(1);
});
const context = browser.contexts()[0];
const pages = () => context.pages();
await expect.poll(() => pages().some((p) => !p.url().includes("?")), { timeout: 15000 }).toBe(true);
const manager = pages().find((p) => !p.url().includes("?"));
const invoke = (cmd, args) =>
  manager.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [cmd, args]);
// What Windows reports, for one player or for the one it calls current.
const windows = (app) =>
  JSON.parse(
    execFileSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "tests/now-playing.ps1", ...(app ? ["-App", app] : [])],
      { encoding: "utf8" },
    ).trim(),
  );

const response = await fetch("http://localhost:1420/registry/index.json");
if (!response.ok) throw new Error(`The local catalog returned ${response.status}; is npm run dev running?`);
const catalog = await response.json();
async function install(id) {
  const pkg = catalog.widgets.find((w) => w.id === id).package;
  const widgetId = await invoke("install_widget", { package: pkg, source: `catalog:${id}` });
  await expect.poll(() => pages().some((p) => p.url().includes(`widget=${widgetId}`)), { timeout: 10000 }).toBe(true);
  const page = pages().find((p) => p.url().includes(`widget=${widgetId}`));
  const isCode = (f) => f.url().startsWith("http://stillcode.localhost/");
  await expect.poll(() => page.frames().some(isCode), { timeout: 10000 }).toBe(true);
  return { widgetId, page, frame: page.frames().find(isCode) };
}

// Now playing shows what Windows reports for the player it picked. (With two
// players going, Windows' "current" one can change at any moment.)
const music = await install("now-playing");
let truth = windows();
if (truth) {
  await expect.poll(() => music.frame.evaluate(() => !!still.media), { timeout: 10000 }).toBe(true);
  const media = await music.frame.evaluate(() => ({ ...still.media, art: still.media.art.slice(0, 30) }));
  console.log("Still reports", media);
  truth = windows(media.app);
  console.log("Windows reports", truth);
  await expect(music.frame.locator(".title")).toHaveText(truth.title, { timeout: 10000 });
  if (truth.artist) await expect(music.frame.locator(".artist")).toHaveText(truth.artist);
  if (media.playing !== truth.playing) throw new Error("play state differs from Windows");
  if (truth.playing && media.duration > 0) {
    const share = () => music.frame.locator(".line span").evaluate((el) => parseFloat(el.style.width) || 0);
    const before = await share();
    await expect.poll(share, { timeout: 5000 }).toBeGreaterThan(before);
  }
  // Album art arrives as an image the sandbox can show.
  await invoke("patch_widget", { id: music.widgetId, patch: { values: { art: true } } });
  if (media.art) {
    await expect
      .poll(() => music.frame.locator(".art").evaluate((img) => img.complete && img.naturalWidth), { timeout: 8000 })
      .toBeGreaterThan(0);
  }
} else {
  await expect(music.frame.locator(".music")).toBeHidden({ timeout: 5000 });
}
await music.page.screenshot({ path: `${out}/native-now-playing.png` });

// A font imported and picked straight away reaches the widget.
const day = await install("day-and-time");
const bytes = await fs.readFile("node_modules/@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff2");
const font = await invoke("import_font", { name: "Test Sans.woff2", data: Array.from(bytes) });
await invoke("patch_widget", { id: day.widgetId, patch: { values: { dayFont: font.family } } });
await expect
  .poll(
    () =>
      day.frame.evaluate(
        (family) => [...document.fonts].some((f) => f.family.replace(/"/g, "") === family && f.status === "loaded"),
        font.family,
      ),
    { timeout: 8000 },
  )
  .toBe(true);
const used = await day.frame.locator(".day span").evaluate((el) => getComputedStyle(el).fontFamily);
if (!used.includes(font.family)) throw new Error(`day font is ${used}`);
await day.page.screenshot({ path: `${out}/native-day-and-time.png` });

// A widget without Playback control can't drive the player, even by calling
// the app directly from its window.
const refused = await day.page
  .evaluate(() => window.__TAURI_INTERNALS__.invoke("media_control", { action: "toggle" }))
  .then(() => "accepted", (e) => String(e));
if (!refused.includes("can't control playback")) throw new Error(`control without permission: ${refused}`);

// Clicking the song on a desktop widget that can still be dragged reaches the
// widget and pauses the player; clicking again resumes the same player.
const shownApp = await music.frame.evaluate(() => still.media?.app);
const playing = () => windows(shownApp)?.playing;
const clickTitle = async (options) => {
  const box = await music.frame.locator(".title").boundingBox();
  await music.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, options);
};
let paused = false;
if (truth?.playing && (await music.frame.evaluate(() => still.media?.canPlayPause))) {
  await clickTitle();
  await expect.poll(playing, { timeout: 6000 }).toBe(false);
  await expect(music.frame.locator(".music")).toHaveClass(/paused/, { timeout: 4000 });
  await clickTitle();
  await expect.poll(playing, { timeout: 6000 }).toBe(true);
  paused = true;
}

// Locked: no dragging or resizing, the frame gets the mouse, and right-click
// inside it still opens Still's menu.
await invoke("patch_widget", { id: music.widgetId, patch: { locked: true } });
await expect(music.page.locator(".overlay.locked")).toHaveCount(1);
await expect(music.page.locator(".resize-handle")).toHaveCount(0);
const events = await music.page.locator("iframe.code-frame").evaluate((f) => getComputedStyle(f).pointerEvents);
if (events !== "auto") throw new Error(`locked frame pointer-events: ${events}`);
await clickTitle({ button: "right" });
await expect(music.page.getByRole("menu", { name: "Widget actions" })).toBeVisible({ timeout: 4000 });
await expect(music.page.getByRole("menuitemcheckbox", { name: "Lock position" })).toHaveAttribute("aria-checked", "true");
await music.page.keyboard.press("Escape");

console.log(JSON.stringify({ music: music.widgetId, day: day.widgetId, font: font.family }));
await browser.close();
console.log(
  `PASS: ${truth ? `now playing matches Windows (${truth.title})` : "now playing hides with nothing playing"}, ` +
    `imported font reaches a code widget right after import, playback control needs permission, ` +
    `${paused ? "clicking the song paused and resumed the player, " : ""}lock position and right-click in locked widgets`,
);
