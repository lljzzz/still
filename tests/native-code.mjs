// Native checks for code widgets: sandbox isolation, data delivery and audio.
// Launch the app with an isolated STILL_DATA_DIR and
// the DevTools port first: scripts/test-app.ps1 does both.
import { chromium, expect } from "@playwright/test";
import fs from "node:fs/promises";
const out = process.env.QA_OUT ?? "qa/v0.4";
await fs.mkdir(out, { recursive: true });
const browser = await chromium.connectOverCDP("http://127.0.0.1:9223").catch(() => {
  console.error("Can't reach the test copy of Still. Start it with scripts/test-app.ps1 first.");
  process.exit(1);
});
const context = browser.contexts()[0];
const pages = () => context.pages();
await expect.poll(() => pages().some((p) => !p.url().includes("?")), { timeout: 15000 }).toBe(true);
const manager = pages().find((p) => !p.url().includes("?"));
await manager.reload();
await expect(manager.locator(".library-card")).not.toHaveCount(0, { timeout: 15000 });
const invoke = (cmd, args) =>
  manager.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [cmd, args]);

// A probe widget that tries everything a hostile widget might.
const probe = {
  format: "still-widget", version: 1, kind: "code", name: "Probe", author: "QA", description: "",
  width: 300, height: 120,
  code: {
    html: "<div id=out>waiting</div>",
    css: "",
    js: `
const r = {};
r.tauri = typeof window.__TAURI_INTERNALS__?.invoke;
r.invoke = await Promise.race([
  Promise.resolve()
    .then(() => window.__TAURI_INTERNALS__.invoke("get_config"))
    .then(() => "answered", () => "failed"),
  new Promise((ok) => setTimeout(() => ok("no answer"), 2000)),
]);
r.ipc = typeof window.__TAURI_IPC__;
r.webview = typeof (window.chrome && window.chrome.webview);
try { r.parentDoc = typeof parent.document.body; } catch (e) { r.parentDoc = "blocked"; }
try { localStorage.length; r.storage = "open"; } catch (e) { r.storage = "blocked"; }
try { top.location.href = "https://example.com"; r.navigate = "allowed"; } catch (e) { r.navigate = "blocked"; }
r.fetch = await fetch("https://example.com").then(() => "allowed", () => "blocked");
r.ipcFetch = await fetch("http://ipc.localhost/get_config", { method: "POST" }).then(() => "allowed", () => "blocked");
r.values = still.values.answer;
r.theme = still.theme.accent;
await new Promise((ok) => still.on("metrics", ok));
r.metrics = typeof still.metrics.cpu;
document.getElementById("out").textContent = JSON.stringify(r);
`,
    permissions: ["metrics"],
    fields: [{ key: "answer", label: "Answer", type: "number", default: 42 }],
  },
};
const probeId = await invoke("install_widget", { package: probe, source: "" });
await expect.poll(() => pages().some((p) => p.url().includes(`widget=${probeId}`)), { timeout: 10000 }).toBe(true);
const overlay = pages().find((p) => p.url().includes(`widget=${probeId}`));
await expect.poll(() => overlay.frames().some((f) => f.url().startsWith("http://stillcode.localhost/")), { timeout: 10000 }).toBe(true);
const frame = overlay.frames().find((f) => f.url().startsWith("http://stillcode.localhost/"));
await expect(frame.locator("#out")).not.toHaveText("waiting", { timeout: 15000 });
const result = JSON.parse(await frame.locator("#out").textContent());
console.log("sandbox probe", result);
const expected = {
  ipc: "undefined",
  webview: "undefined",
  parentDoc: "blocked",
  storage: "blocked",
  navigate: "blocked",
  fetch: "blocked",
  ipcFetch: "blocked",
  values: 42,
  metrics: "number",
};
for (const [k, v] of Object.entries(expected))
  if (result[k] !== v) throw new Error(`sandbox: ${k} was ${result[k]}, expected ${v}`);
if (result.invoke === "answered") throw new Error("sandbox: an app command answered");
const headers = await frame.evaluate(() => document.querySelector("meta[http-equiv]")?.content ?? "");
if (!headers.includes("connect-src 'none'")) throw new Error("code document lost its policy");

// Even a raw WebView2 message from the frame can't change the app.
await frame.evaluate((id) => {
  try {
    window.chrome?.webview?.postMessage(JSON.stringify({ cmd: "patch_widget", payload: { id, patch: { name: "Changed" } } }));
  } catch {}
}, probeId);
await new Promise((r) => setTimeout(r, 1500));
const after = await invoke("get_config");
if (after.widgets[probeId].name !== "Probe") throw new Error("widget code changed app state");

// Changing a setting reaches the running widget without reloading it.
await invoke("patch_widget", { id: probeId, patch: { values: { answer: 7 } } });
await expect.poll(() => frame.evaluate(() => still.values.answer), { timeout: 5000 }).toBe(7);

// Audio: install Music bars from the local catalog and check frames arrive.
const response = await fetch("http://localhost:1420/registry/index.json");
if (!response.ok) throw new Error(`The local catalog returned ${response.status}; is npm run dev running?`);
const catalog = await response.json();
const bars = catalog.widgets.find((w) => w.id === "music-bars").package;
const barsId = await invoke("install_widget", { package: bars, source: "catalog:music-bars" });
await expect.poll(() => pages().some((p) => p.url().includes(`widget=${barsId}`)), { timeout: 10000 }).toBe(true);
const barsWindow = pages().find((p) => p.url().includes(`widget=${barsId}`));
await expect.poll(() => barsWindow.frames().some((f) => f.url().startsWith("http://stillcode.localhost/")), { timeout: 10000 }).toBe(true);
const barsFrame = barsWindow.frames().find((f) => f.url().startsWith("http://stillcode.localhost/"));
// Frames arrive even in silence (as zeros), which proves the pipeline is connected.
await expect.poll(() => barsFrame.evaluate(() => still.audio !== null), { timeout: 10000 }).toBe(true);
const frames = await barsFrame.evaluate(
  () =>
    new Promise((resolve) => {
      let count = 0;
      let loudest = 0;
      still.on("audio", (a) => {
        count++;
        loudest = Math.max(loudest, ...a.bands);
      });
      setTimeout(() => resolve({ count, loudest }), 3000);
    }),
);
console.log("audio frames in 3 s", frames);

// Choosing a device: a connected one is used, and one that isn't connected
// falls back to the Windows default with a single message.
const countFrames = () =>
  barsFrame.evaluate(
    () =>
      new Promise((resolve) => {
        let count = 0;
        const off = still.on("audio", () => count++);
        setTimeout(() => (off(), resolve(count)), 2500);
      }),
  );
const settings = (await invoke("get_config")).settings;
const devices = await invoke("list_audio_outputs");
if (!devices.length) throw new Error("no playback devices listed");
await invoke("update_settings", { settings: { ...settings, audioOutput: devices[0] } });
const onDevice = await countFrames();
await invoke("update_settings", { settings: { ...settings, audioOutput: "Unplugged speakers (test)" } });
await expect(manager.getByRole("alert")).toContainText("Unplugged speakers (test) isn't available", { timeout: 6000 });
const onFallback = await countFrames();
const repeats = await manager.evaluate(() => document.querySelectorAll("[role=alert]").length);
await invoke("update_settings", { settings });
console.log("audio devices", { listed: devices.length, framesOnDevice: onDevice, framesOnFallback: onFallback, alerts: repeats });
if (!onDevice || !onFallback) throw new Error("audio stopped after changing the device");
await barsWindow.screenshot({ path: `${out}/native-music-bars.png` });
await overlay.screenshot({ path: `${out}/native-probe.png` });
await manager.screenshot({ path: `${out}/native-library-code.png` });
console.log(JSON.stringify({ probeId, barsId }));
await browser.close();
console.log("PASS: sandbox blocks app, parent, storage, navigation and network; settings and metrics arrive");
