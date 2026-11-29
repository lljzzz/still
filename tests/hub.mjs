// Run `npm run dev` first. Exercises the browser preview of the manager.
import { chromium, expect } from "@playwright/test";
import fs from "node:fs/promises";
const out = "qa/v0.6";
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1220, height: 820 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await page.goto("http://127.0.0.1:1420");
await page.evaluate(() => document.fonts.ready);
await expect(page.locator(".library-card")).toHaveCount(2);

// Switch knobs sit centered in their track.
const knob = await page.locator(".library-card .toggle").first().evaluate((t) => {
  const a = t.getBoundingClientRect(),
    b = t.firstElementChild.getBoundingClientRect();
  return { top: b.top - a.top, bottom: a.bottom - b.bottom };
});
expect(knob.top).toBe(knob.bottom);
await page.screenshot({ path: `${out}/library.png` });

await page.getByRole("button", { name: "Edit Clock & date" }).click();
await expect(page.getByText("Widget preview", { exact: true })).toHaveCount(0);
await expect(page.getByText("Changes appear on your desktop instantly.")).toHaveCount(0);
await expect(page.getByText("Browser preview. Desktop windows need the app.")).toBeVisible();
// Nothing outside the inspector and preview column may scroll the window.
expect(
  await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
).toBe(0);
await page.getByRole("slider", { name: "Background opacity" }).fill("0");
await expect(page.locator(".selected-widget .widget-face")).toHaveCSS(
  "background-color",
  "rgba(24, 29, 25, 0)",
);
await page.getByRole("combobox", { name: "Blur" }).selectOption("wallpaper");
await page.getByRole("slider", { name: "Blur strength" }).fill("30");
await expect(page.locator(".selected-widget .widget-face")).toHaveCSS(
  "backdrop-filter",
  "blur(30px)",
);
await page.getByRole("slider", { name: "Padding" }).fill("40");
await expect(page.locator(".selected-widget .clock-content")).toHaveCSS(
  "padding-top",
  "40px",
);
await page.getByRole("switch", { name: "Text shadow" }).click();
await expect(page.locator(".selected-widget .widget-face")).toHaveClass(/text-shadow/);
await page.getByRole("tab", { name: "Content" }).click();
await page.getByRole("switch", { name: "Show seconds", exact: true }).click();
await expect(page.locator(".selected-widget .seconds-track")).toHaveCount(0);
await expect(page.locator(".selected-widget .clock-seconds")).toHaveCount(0);
await page.getByRole("combobox", { name: "Date format" }).selectOption("iso");
await expect(page.locator(".selected-widget .clock-date")).toHaveText(
  /^\d{4}-\d{2}-\d{2}$/,
);
await page.getByRole("tab", { name: "Appearance" }).click();
await page.getByRole("slider", { name: "Background opacity" }).fill("40");
await page.waitForTimeout(1100);
await page.getByRole("slider", { name: "Background opacity" }).fill("50");
await page.waitForTimeout(1200);
await expect(page.getByText("Changes saved", { exact: true })).toHaveCount(0);
await expect(page.getByText("Changes saved", { exact: true })).toBeVisible({
  timeout: 3000,
});
await page
  .locator('input[aria-label="Import font file"]')
  .setInputFiles(
    "node_modules/@fontsource/manrope/files/manrope-latin-400-normal.woff2",
  );
await expect(page.getByRole("combobox", { name: "Font family" })).not.toHaveValue(
  "Manrope",
);
await page.getByRole("slider", { name: "Border width" }).fill("2");
await expect(page.locator(".selected-widget .widget-face")).toHaveCSS(
  "border-top-width",
  "2px",
);
await page.getByRole("slider", { name: "Border width" }).fill("0");
await page.screenshot({ path: `${out}/editor-clock.png` });

// System monitor: metrics, order and every meter style.
await page.getByRole("button", { name: "System monitor" }).click();
await page.getByRole("tab", { name: "Content" }).click();
await page.getByRole("switch", { name: "Show Uptime" }).click();
await page.getByRole("button", { name: "Move Uptime up" }).click();
await expect(page.locator(".selected-widget .meter-name").nth(3)).toHaveText(
  "Uptime",
);
for (const style of ["Rings", "Graph", "Text", "Bars"]) {
  await page.getByRole("radio", { name: style }).click();
  await expect(page.locator(".selected-widget .system-content")).toHaveClass(
    new RegExp(`meter-${style.toLowerCase()}`),
  );
  const overflow = await page
    .locator(".selected-widget .system-content")
    .evaluate((el) => {
      const face = el.closest(".widget-face").getBoundingClientRect();
      return [...el.querySelectorAll(".meter, .system-title")].some((m) => {
        const r = m.getBoundingClientRect();
        return r.bottom > face.bottom + 0.5 || r.top < face.top - 0.5;
      });
    });
  expect(overflow, `${style} meters stay inside the widget`).toBe(false);
  await page.screenshot({ path: `${out}/system-${style.toLowerCase()}.png` });
}
await expect(page.getByText("LIVE", { exact: true })).toHaveCount(0);
await page.getByRole("switch", { name: "Title" }).click();
await expect(page.locator(".selected-widget .system-title")).toHaveCount(0);

await page.setViewportSize({ width: 3440, height: 1440 });
await page.screenshot({ path: `${out}/editor-ultrawide.png` });
const editor = await page.locator(".editor-bound").boundingBox();
expect(editor.width).toBeLessThan(1600);
await page.setViewportSize({ width: 960, height: 680 });
await page.screenshot({ path: `${out}/editor-small.png` });
expect(
  await page.evaluate(
    () =>
      document.documentElement.scrollWidth <= innerWidth &&
      document.documentElement.scrollHeight <= innerHeight,
  ),
).toBe(true);
await page.setViewportSize({ width: 1220, height: 820 });

// Market: the local registry, filters, install state and package import.
await page.getByRole("button", { name: "Market", exact: true }).click();
await expect(page.locator(".market-card:not(.placeholder)")).toHaveCount(16);
await page.screenshot({ path: `${out}/market.png` });
await page.getByRole("tab", { name: "System" }).click();
await expect(page.locator(".market-card")).toHaveCount(5);
await page.getByRole("tab", { name: "All" }).click();
await page.getByRole("textbox", { name: "Search the market" }).fill("rings");
await expect(page.locator(".market-card")).toHaveCount(1);
await page.getByRole("button", { name: "Install Resource rings" }).click();
await expect(page.getByRole("heading", { name: "Live preview" })).toBeVisible();
await expect(page.locator(".selected-widget .meter-rings")).toHaveCount(1);
await expect(page.locator(".installed-nav>button")).toHaveCount(4);
await page.getByRole("button", { name: "Market", exact: true }).click();
await page.getByRole("textbox", { name: "Search the market" }).fill("rings");
await expect(
  page.getByRole("button", { name: "Add another Resource rings" }),
).toBeVisible();
await page
  .locator('input[aria-label="Import widget package"]')
  .setInputFiles("examples/notes.still.json");
await expect(page.getByRole("dialog")).toContainText("One thing at a time.");
await page.screenshot({ path: `${out}/market-import.png` });
await page
  .getByRole("dialog")
  .getByRole("button", { name: "Install widget" })
  .click();
await expect(
  page.locator(".selected-widget .custom-widget-content"),
).toContainText("One thing at a time.");
await page.getByRole("tab", { name: "Content" }).click();
await page.getByRole("button", { name: "Add block" }).click();
await page.getByRole("combobox", { name: "Block 4 type" }).selectOption("uptime");
await expect(page.locator(".selected-widget .custom-widget-content")).toContainText(
  "Uptime",
);
await page.screenshot({ path: `${out}/editor-custom.png` });

// Code widgets: create one, break it, see the error, use its settings.
await page.getByRole("button", { name: "My widgets", exact: true }).click();
await page.getByRole("button", { name: "New widget" }).click();
await expect(page.locator(".studio .cm-editor")).toBeVisible();
const frame = page.frameLocator(".studio-preview iframe.code-frame");
await expect(frame.locator(".label")).toHaveText("Hello");
await expect
  .poll(() => frame.locator(".meter span").evaluate((el) => parseFloat(el.style.width) || 0))
  .toBeGreaterThan(0);
await page.screenshot({ path: `${out}/studio.png` });
await page.locator(".studio .cm-content").click();
await page.keyboard.press("Control+End");
await page.keyboard.type("\nmissing.call();");
await expect(page.locator(".studio-error")).toHaveText(
  "JavaScript line 16: missing is not defined",
  { timeout: 5000 },
);
await page.getByRole("tab", { name: "Fields" }).click();
await page.locator(".studio .cm-content").click();
await page.keyboard.press("Control+End");
await page.keyboard.type(",");
await expect(page.locator(".studio-status")).toContainText("Fields aren't valid JSON");
await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
await page.getByRole("button", { name: "Revert" }).click();
await expect(page.locator(".studio-status")).toHaveText("Saved");
await page.locator(".studio-toolbar .back-button").click();
await page.getByRole("tab", { name: "Content" }).click();
await page.locator(".inspector input.name-input").first().fill("Now playing");
await expect(
  page.frameLocator(".selected-widget iframe.code-frame").locator(".label"),
).toHaveText("Now playing");
await page.screenshot({ path: `${out}/editor-code.png` });
await page.getByRole("button", { name: "Market", exact: true }).click();
await page.getByRole("tab", { name: "Code" }).click();
await expect(page.locator(".market-card")).toHaveCount(5);
await page.screenshot({ path: `${out}/market-code.png` });

// Now playing and font settings, with the preview's sample song.
await page.getByRole("button", { name: "Install Now playing" }).click();
const music = page.frameLocator(".selected-widget iframe.code-frame");
await expect(music.locator(".title")).toHaveText("Slow Lights");
await expect(music.locator(".artist")).toHaveText("Harbor Echo");
const share = () =>
  music.locator(".line span").evaluate((el) => parseFloat(el.style.width) || 0);
const before = await share();
expect(before).toBeGreaterThan(0);
await expect.poll(share, { timeout: 4000 }).toBeGreaterThan(before);
await page.getByRole("tab", { name: "Content" }).click();
await page.getByRole("switch", { name: "Song position and length" }).click();
await expect(music.locator(".times")).toHaveText(/^\d+:\d\d \/ 3:34$/);
await page.getByRole("combobox", { name: "Font" }).selectOption("Consolas");
await expect
  .poll(() => music.locator(".title").evaluate((el) => getComputedStyle(el).fontFamily))
  .toContain("Consolas");
// Playback controls on the sample player: click the song, the line and the buttons.
await music.locator(".title").click();
await expect(music.locator(".music")).toHaveClass(/paused/);
await music.locator(".title").click();
await expect(music.locator(".music")).not.toHaveClass(/paused/);
await page.getByRole("switch", { name: "Previous, play and next buttons" }).click();
await music.getByRole("button", { name: "Next" }).click();
await expect(music.locator(".title")).toHaveText("Paper Moons");
const line = await music.locator(".seek").boundingBox();
await music.locator(".seek").click({ position: { x: line.width / 2, y: line.height / 2 } });
await expect(music.locator(".times")).toHaveText(/^1:3\d \/ 3:07$/);
await music.getByRole("button", { name: "Play or pause" }).click();
await expect(music.locator(".music")).toHaveClass(/paused/);
await page.screenshot({ path: `${out}/editor-now-playing.png` });
await page.getByRole("button", { name: "Market", exact: true }).click();
await page.getByRole("tab", { name: "Code" }).click();
await page.getByRole("button", { name: "Install Day & time" }).click();
const days = page.frameLocator(".selected-widget iframe.code-frame");
const weekday = new Date().toLocaleDateString("en-US", { weekday: "long" });
await expect(days.locator(".day span")).toHaveText(weekday);
await page.getByRole("tab", { name: "Content" }).click();
await page.getByRole("combobox", { name: "Under the day" }).selectOption("Time");
await expect(days.locator(".when")).toHaveText(/^\d\d:\d\d$/);
await page.screenshot({ path: `${out}/editor-day-and-time.png` });

// Setups: save the desktop, change it, switch back, export and import.
await page.getByRole("button", { name: "Setups", exact: true }).click();
await expect(page.getByRole("heading", { name: "No setups yet" })).toBeVisible();
await page.getByRole("button", { name: "Save current desktop" }).click();
await page.getByRole("textbox", { name: "Setup name" }).fill("Evening");
await page.getByRole("button", { name: "Save setup" }).click();
await expect(page.locator(".setup-card")).toHaveCount(1);
await expect(page.locator(".setup-card")).toContainText("On desktop");
await page.locator(".hub-nav").getByRole("button", { name: /My widgets/ }).click();
await page.getByRole("switch", { name: "Show Notes" }).click();
await expect(page.getByRole("switch", { name: "Show Notes" })).not.toBeChecked();
await page.getByRole("button", { name: "Setups", exact: true }).click();
await page.getByRole("button", { name: "Save current desktop" }).click();
await page.getByRole("textbox", { name: "Setup name" }).fill("Quiet");
await page.getByRole("button", { name: "Save setup" }).click();
await expect(page.locator(".setup-card")).toHaveCount(2);
await page.getByRole("button", { name: "Switch to Evening" }).click();
await expect(page.getByRole("dialog")).toContainText("Your current desktop is saved as Quiet.");
await page.getByRole("dialog").getByRole("button", { name: "Switch", exact: true }).click();
await expect(page.locator(".setup-card").filter({ hasText: "Evening" })).toContainText("On desktop");
await page.screenshot({ path: `${out}/setups.png` });
await page.locator(".hub-nav").getByRole("button", { name: /My widgets/ }).click();
await expect(page.getByRole("switch", { name: "Show Notes" })).toBeChecked();
await page.getByRole("button", { name: "Setups", exact: true }).click();
const [download] = await Promise.all([
  page.waitForEvent("download"),
  page.locator(".setup-card").filter({ hasText: "Evening" }).getByRole("button", { name: "Export" }).click(),
]);
const exported = JSON.parse(await fs.readFile(await download.path(), "utf8"));
expect(exported.format).toBe("still-setup");
expect(exported.widgets.length).toBeGreaterThan(5);
// The font imported for Clock & date travels inside the file.
expect(exported.fonts).toHaveLength(1);
await page.locator('input[aria-label="Import setup file"]').setInputFiles(await download.path());
await expect(page.getByRole("dialog")).toContainText("Add Evening?");
await expect(page.getByRole("dialog")).toContainText("Now playing, Playback control");
await page.screenshot({ path: `${out}/setup-import.png` });
await page.getByRole("button", { name: "Add to setups" }).click();
await expect(page.locator(".setup-card")).toHaveCount(3);

await page.getByRole("button", { name: "Settings", exact: true }).click();
await page.getByRole("textbox", { name: "Catalog address" }).fill("ftp://nope");
await expect(page.getByText("The address must start with https://")).toBeVisible();
await page.getByRole("textbox", { name: "Catalog address" }).fill("");
const shortcut = page.getByRole("textbox", {
  name: "Market shortcut",
  exact: true,
});
await shortcut.focus();
await shortcut.press("Control+m");
await expect(shortcut).toHaveValue("Ctrl+M");
await page.getByRole("heading", { name: "Settings", exact: true }).click();
await page.keyboard.press("Control+m");
await expect(
  page.getByRole("heading", { name: "Market", exact: true }),
).toBeVisible();
await page.getByRole("button", { name: "Settings", exact: true }).click();
await page.screenshot({ path: `${out}/settings.png` });
await page.reload();
await page.getByRole("button", { name: "Settings", exact: true }).click();
await expect(
  page.getByRole("textbox", { name: "Market shortcut", exact: true }),
).toHaveValue("Ctrl+M");
expect(errors).toEqual([]);
await browser.close();
console.log(
  "PASS: centered switches, no window scroll, preview copy, blur/padding/shadow, clock content, system metrics and all meter styles, Market catalog/filter/search/install/import, block editing, code widgets (new widget, error lines, fields, live settings), now playing, playback controls and font settings, setups (save, switch, export, import), catalog address validation, shortcuts and persistence.",
);
