import { chromium, expect } from "@playwright/test";
import fs from "node:fs/promises";
await fs.mkdir("qa", { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage();
await page.goto("http://127.0.0.1:1420");
await page.getByRole("button", { name: "Edit Clock & date" }).click();
await page.getByRole("slider", { name: "Content scale" }).fill("200");
await page.getByRole("tab", { name: "Content" }).click();
await page.getByRole("switch", { name: "24-hour time" }).click();
await page.goto("http://127.0.0.1:1420/?widget=clock");
await page.evaluate(() => document.fonts.ready);
for (const [width, height] of [
  [280, 190],
  [1000, 190],
  [280, 800],
]) {
  await page.setViewportSize({ width, height });
  await page.screenshot({ path: `qa/resize-${width}x${height}.png` });
  const overflow = await page
    .locator(".clock-content > *")
    .evaluateAll((elements) =>
      elements
        .map((el) => ({
          name: el.className,
          rect: el.getBoundingClientRect().toJSON(),
        }))
        .filter(
          ({ rect: r }) =>
            r.x < 0 ||
            r.y < 0 ||
            r.right > innerWidth ||
            r.bottom > innerHeight,
        ),
    );
  expect(
    overflow,
    `${width}x${height} must keep clock content inside the window`,
  ).toEqual([]);
}
await browser.close();
console.log(
  "PASS: 200% clock scale at minimum, wide-short and narrow-tall window sizes.",
);
