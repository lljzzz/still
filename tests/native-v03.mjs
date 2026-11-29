// Native checks for 0.3. Launch the app with an isolated STILL_DATA_DIR and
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
await expect.poll(() => pages().some((p) => p.url().includes("widget=clock")), { timeout: 15000 }).toBe(true);
const manager = pages().find(
  (p) => !p.url().includes("?") || p.url().endsWith("/"),
);
if (!manager) throw new Error("Native manager not found");
const errors = [];
manager.on("pageerror", (e) => {
  const details = e.stack ?? e.message;
  console.error("MANAGER PAGE ERROR:", details);
  errors.push(details);
});
await manager.bringToFront();
await manager.reload();
await expect(manager.locator(".library-card")).not.toHaveCount(0, { timeout: 15000 });

// v2 profile migrated: old blur=false became blur mode "off", geometry kept.
const config = await manager.evaluate(() => window.__TAURI_INTERNALS__.invoke("get_config"));
console.log("schema", config.schemaVersion, Object.values(config.widgets).map((w) => [w.id, w.appearance.blurMode, w.x, w.y, w.width, w.height, w.metrics.join("+")]));
if (config.schemaVersion !== 3) throw new Error("profile was not migrated");

// Real metrics reach the manager.
const metrics = await manager.evaluate(() => window.__TAURI_INTERNALS__.invoke("get_metrics"));
console.log("metrics", {
  cpu: Math.round(metrics.cpu),
  cores: metrics.cores.length,
  disks: metrics.disks.map((d) => d.mount),
  swap: metrics.totalSwap > 0,
  netDown: Math.round(metrics.netDown),
  uptime: metrics.uptime,
});
const wallpaper = await manager.evaluate(() => window.__TAURI_INTERNALS__.invoke("get_wallpaper_info"));
console.log("wallpaper", wallpaper);
await manager.screenshot({ path: `${out}/native-library.png` });

// Turn the system monitor into rings with more metrics; check the desktop window follows.
await manager.getByRole("button", { name: "Edit System monitor" }).click();
await manager.getByRole("tab", { name: "Content" }).click();
for (const m of ["Disk", "Network", "Uptime"]) {
  const s = manager.getByRole("switch", { name: `Show ${m}` });
  if ((await s.getAttribute("aria-checked")) !== "true") await s.click();
}
await manager.getByRole("radio", { name: "Rings" }).click();
const system = pages().find((p) => p.url().includes("widget=system"));
await expect(system.locator(".meter-rings .meter")).toHaveCount(5);
await expect(system.getByText("LIVE", { exact: true })).toHaveCount(0);
await manager.screenshot({ path: `${out}/native-editor-system.png` });

// Wallpaper blur on the clock.
await manager.getByRole("button", { name: "Clock & date" }).click();
await manager.getByRole("tab", { name: "Appearance" }).click();
await manager.getByRole("combobox", { name: "Blur" }).selectOption("wallpaper");
await manager.getByRole("slider", { name: "Blur strength" }).fill("24");
await manager.getByRole("slider", { name: "Background opacity" }).fill("20");
const clock = pages().find((p) => p.url().includes("widget=clock"));
await expect
  .poll(() => clock.locator(".overlay").evaluate((el) => getComputedStyle(el).backgroundImage), { timeout: 10000 })
  .toMatch(/^url\("blob:/);
await expect(clock.locator(".widget-face")).toHaveCSS("backdrop-filter", "blur(24px)");
const bg = await clock.locator(".overlay").evaluate((el) => {
  const s = getComputedStyle(el);
  return { size: s.backgroundSize, position: s.backgroundPosition };
});
console.log("clock wallpaper layer", bg);
await manager.screenshot({ path: `${out}/native-editor-clock-blur.png` });

// Market reads the catalog and installs a package as its own desktop window.
await manager.getByRole("button", { name: "Market", exact: true }).click();
const getConfig = () => manager.evaluate(() => window.__TAURI_INTERNALS__.invoke("get_config"));

async function setCatalog(url) {
  await manager.getByRole("button", { name: "Settings", exact: true }).click();
  await manager.getByRole("textbox", { name: "Catalog address" }).fill(url);
  // Save stays disabled when the address is already saved.
  const save = manager.getByRole("button", { name: "Save", exact: true });
  if (await save.isEnabled()) await save.click();
  await expect.poll(async () => (await getConfig()).settings.catalogUrl).toBe(url);
  await manager.getByRole("button", { name: "Market", exact: true }).click();
}
if (!manager.url().startsWith("http://localhost") && !(await getConfig()).settings.catalogUrl) {
  // Production builds read the published catalog by default.
  await expect(manager.locator(".market-card:not(.placeholder)").nth(2)).toBeVisible({ timeout: 15000 });
  await manager.screenshot({ path: `${out}/native-market-default.png` });
  // HTTPS catalogs are allowed; a file that isn't a catalog gives a clear message.
  await setCatalog("https://raw.githubusercontent.com/tauri-apps/tauri/dev/package.json");
  await expect(manager.getByRole("alert")).toContainText(
    /doesn't point to a catalog file|returned 404/,
    { timeout: 15000 },
  );
}
// The rest uses the local catalog served by `npm run dev`.
await setCatalog("http://localhost:1420/registry/index.json");
await expect(manager.locator(".market-card:not(.placeholder)")).toHaveCount(16, { timeout: 10000 });
await manager.screenshot({ path: `${out}/native-market.png` });
await manager.getByRole("textbox", { name: "Search the market" }).fill("activity");
await manager.getByRole("button", { name: "Install Activity graph" }).click();
await expect
  .poll(() => pages().filter((p) => p.url().includes("widget=system-")).length, { timeout: 10000 })
  .toBe(1);
const graph = pages().find((p) => p.url().includes("widget=system-"));
await expect(graph.locator(".meter-graph .sparkline")).toHaveCount(2, { timeout: 10000 });
const installed = await manager.evaluate(() => window.__TAURI_INTERNALS__.invoke("get_config"));
const added = Object.values(installed.widgets).find((w) => w.source === "catalog:activity-graph");
console.log("installed", added && [added.id, added.width, added.height, added.meterStyle, added.metrics]);
await manager.screenshot({ path: `${out}/native-editor-installed.png` });
for (const [name, p] of [["clock", clock], ["system", system], ["graph", graph]])
  await p.screenshot({ path: `${out}/native-window-${name}.png` });
if (errors.length) throw new Error(errors.join("\n"));
await browser.close();
console.log("PASS: native migration, metrics, rings, wallpaper blur and catalog install");
