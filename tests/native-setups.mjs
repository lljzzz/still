// Native checks for snapping and setups. Start a fresh test copy with
// scripts/test-app.ps1 and `npm run dev` (for the local catalog) first.
import { chromium, expect } from "@playwright/test";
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
const config = () => invoke("get_config");
const widgetPage = (id) => pages().find((p) => p.url().includes(`widget=${id}`));
// Physical rectangles of the widgets, as the snapping code sees them.
const rects = async () => Object.fromEntries((await invoke("snap_targets")).widgets.map((w) => [w.id, w]));

// --- Snapping: drag System monitor next to Clock & date, a few px off. ---
await expect.poll(() => pages().filter((p) => p.url().includes("widget=")).length, { timeout: 15000 }).toBe(2);
const clock = widgetPage("clock");
const system = widgetPage("system");
const scale = await system.evaluate(() => devicePixelRatio);
const before = await rects();
const b = before.clock;
const a = before.system;
/** Drags with the mouse so the pointer ends up `dx`, `dy` CSS px from where it started on screen. */
async function drag(page, dx, dy, during) {
  const start = { x: 40, y: 40 };
  const origin = await page.evaluate(() => ({ x: screenX, y: screenY }));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const steps = 14;
  for (let i = 1; i <= steps; i++) {
    // The window moves under the pointer, so aim at a screen point each step.
    const win = await page.evaluate(() => ({ x: screenX, y: screenY }));
    await page.mouse.move(
      origin.x + start.x + (dx * i) / steps - win.x,
      origin.y + start.y + (dy * i) / steps - win.y,
    );
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(250);
  const seen = during ? await during() : null;
  await page.mouse.up();
  await page.waitForTimeout(300);
  return seen;
}
// Aim for 5 px right of the clock's right edge and 3 px below its top.
const aimX = (b.x + b.width + 5 * scale - a.x) / scale;
const aimY = (b.y + 3 * scale - a.y) / scale;
const guides = await drag(system, aimX, aimY, async () => ({
  own: await system.locator(".snap-guide").evaluateAll((els) => els.map((e) => e.className)),
  other: await clock.locator(".snap-guide").evaluateAll((els) => els.map((e) => e.className)),
}));
const after = (await rects()).system;
console.log("snapped", { clockRight: b.x + b.width, clockTop: b.y, systemLeft: after.x, systemTop: after.y, guides });
if (after.x !== b.x + b.width || after.y !== b.y) throw new Error("System monitor didn't snap to Clock & date");
if (!guides.own.some((c) => c.includes("left")) || !guides.other.some((c) => c.includes("right")))
  throw new Error("snap guides didn't show on both widgets");
await expect(system.locator(".snap-guide")).toHaveCount(0);
await expect(clock.locator(".snap-guide")).toHaveCount(0);

// Holding Alt drags freely.
await system.keyboard.down("Alt");
await drag(system, 6, 0);
await system.keyboard.up("Alt");
const free = (await rects()).system;
if (Math.abs(free.x - (after.x + 6 * scale)) > 1) throw new Error(`Alt-drag still snapped (${free.x})`);

// --- Setups ---
await invoke("save_setup", { name: "Two" });
const response = await fetch("http://localhost:1420/registry/index.json");
if (!response.ok) throw new Error(`The local catalog returned ${response.status}; is npm run dev running?`);
const catalog = await response.json();
const pkg = catalog.widgets.find((w) => w.id === "day-and-time").package;
await invoke("install_widget", { package: pkg, source: "catalog:day-and-time" });
await invoke("save_setup", { name: "Three" });
let setups = (await config()).setups;
if (setups.map((s) => s.widgets.length).join() !== "2,3") throw new Error("setups didn't save");

// Switching back closes the extra widget and puts the rest where they were.
await invoke("apply_setup", { id: setups[0].id });
await expect.poll(() => pages().filter((p) => p.url().includes("widget=")).length, { timeout: 15000 }).toBe(2);
const two = Object.values((await config()).widgets);
const saved = setups[0].widgets;
for (const w of saved) {
  const now = two.find((x) => x.name === w.name);
  if (!now || Math.abs(now.x - w.x) > 1 || Math.abs(now.y - w.y) > 1) throw new Error(`${w.name} moved when switching`);
}
await invoke("apply_setup", { id: setups[1].id });
await expect.poll(() => pages().filter((p) => p.url().includes("widget=")).length, { timeout: 15000 }).toBe(3);

// A setup from another PC: a font that isn't installed falls back, and a
// widget placed off every screen is brought onto the main one.
const stranger = structuredClone(saved[0]);
stranger.x = 19000;
stranger.y = 19000;
stranger.appearance.font = "font-123456";
await invoke("add_setup", { name: "From a friend", widgets: [stranger] });
setups = (await config()).setups;
const friend = setups.find((s) => s.name === "From a friend");
if (friend.widgets[0].appearance.font !== "Manrope") throw new Error("missing font didn't fall back");
await invoke("apply_setup", { id: friend.id });
await expect.poll(() => pages().filter((p) => p.url().includes("widget=")).length, { timeout: 15000 }).toBe(1);
const placed = Object.values((await config()).widgets)[0];
await expect.poll(async () => (await config()).widgets[placed.id].x, { timeout: 5000 }).toBeLessThan(5000);
console.log("off-screen widget placed at", (await config()).widgets[placed.id].x, (await config()).widgets[placed.id].y);

// Bad input is refused.
const refused = await invoke("add_setup", { name: " ", widgets: [stranger] }).then(() => "accepted", (e) => String(e));
if (!refused.includes("name")) throw new Error(`blank setup name: ${refused}`);
const unknown = await invoke("add_setup", { name: "X", widgets: [{ ...stranger, evil: true }] }).then(() => "accepted", (e) => String(e));
if (!unknown.includes("isn't valid")) throw new Error(`unknown widget field: ${unknown}`);

await manager.screenshot({ path: `${out}/native-setups.png` });
await browser.close();
console.log("PASS: dragging snaps edges between widgets with guides on both, Alt drags freely, setups save, switch, keep positions, fall back on missing fonts, bring off-screen widgets into view and refuse bad input");
