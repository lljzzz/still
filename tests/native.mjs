// Launch an isolated test profile with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=
// --remote-debugging-port=9223 (scripts/test-app.ps1 does this). It exercises the real Tauri commands and windows.
import { chromium, expect } from "@playwright/test";
const browser = await chromium.connectOverCDP("http://127.0.0.1:9223").catch(() => {
  console.error("Can't reach the test copy of Still. Start it with scripts/test-app.ps1 first.");
  process.exit(1);
});
const context = browser.contexts()[0];
const page = context
  .pages()
  .find((p) => !p.url().includes("?") && p.url().includes("tauri.localhost"));
if (!page) throw new Error("Native manager not found");
await page.reload();
await expect(page.locator(".library-card")).toHaveCount(2, { timeout: 15000 });
await page.getByRole("button", { name: "Edit Clock & date" }).click();
await page
  .locator('input[aria-label="Import font file"]')
  .setInputFiles(
    "node_modules/@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff2",
  );
await expect(
  page.getByRole("combobox", { name: "Font family", exact: true }),
).toHaveValue(/^font-/);
const family = await page
  .getByRole("combobox", { name: "Font family", exact: true })
  .inputValue();
const clock = context.pages().find((p) => p.url().includes("widget=clock"));
await expect(clock.locator(".widget-face")).toHaveCSS(
  "font-family",
  `${family}, sans-serif`,
);
await expect
  .poll(() =>
    clock.evaluate(
      (f) =>
        [...document.fonts].some(
          (x) => x.family === f && x.status === "loaded",
        ),
      family,
    ),
  )
  .toBe(true);
await page.getByRole("tab", { name: "Content", exact: true }).click();
await page.getByRole("switch", { name: "Show seconds", exact: true }).click();
await page.getByRole("tab", { name: "Appearance", exact: true }).click();
await expect(clock.locator(".seconds-track")).toHaveCount(0);
await expect(clock.locator(".clock-seconds")).toHaveCount(0);
await page.getByRole("button", { name: "Market", exact: true }).click();
await page
  .locator('input[aria-label="Import widget package"]')
  .setInputFiles("examples/notes.still.json");
await page
  .getByRole("dialog")
  .getByRole("button", { name: "Install widget" })
  .click();
await expect(
  page.locator(".selected-widget .custom-widget-content"),
).toContainText("One thing at a time.");
await expect
  .poll(
    () =>
      context.pages().filter((p) => p.url().includes("widget=custom-")).length,
  )
  .toBe(1);
const custom = context.pages().find((p) => p.url().includes("widget=custom-"));
await expect(custom.locator(".custom-widget-content")).toContainText(
  "One thing at a time.",
);
await page.getByRole("button", { name: "Settings", exact: true }).click();
const shortcut = page.getByRole("textbox", {
  name: "Market shortcut",
  exact: true,
});
await shortcut.focus();
await shortcut.press("Control+m");
await expect(shortcut).toHaveValue("Ctrl+M");
await page.reload();
await page.getByRole("button", { name: "Settings", exact: true }).click();
await expect(
  page.getByRole("textbox", { name: "Market shortcut", exact: true }),
).toHaveValue("Ctrl+M");
await expect(page.getByRole("alert")).toHaveCount(0);
await page.screenshot({ path: "qa/v0.4/native-settings.png" });
await page.getByRole("button", { name: "My widgets 3", exact: true }).click();
await page.getByRole("button", { name: "Edit Clock & date" }).click();
await page
  .getByRole("slider", { name: "Background opacity", exact: true })
  .fill("55");
await page.getByRole("tab", { name: "Behavior", exact: true }).click();
await page.getByRole("switch", { name: "Click-through", exact: true }).click();
await expect(
  page.getByRole("switch", { name: "Click-through", exact: true }),
).toBeChecked();
await page.getByRole("switch", { name: "Click-through", exact: true }).click();
await page.getByRole("tab", { name: "Appearance", exact: true }).click();
await expect(page.getByText("Changes saved", { exact: true })).toBeVisible({
  timeout: 5000,
});
await expect(page.getByText("Changes saved", { exact: true })).toHaveCount(0, {
  timeout: 4000,
});
await page.screenshot({ path: "qa/v0.4/native-editor.png" });
console.log(
  "PASS: native font storage and overlay loading, seconds removal, custom package window creation, keybind persistence, click-through recovery and disk-save notification.",
);
await browser.close();
