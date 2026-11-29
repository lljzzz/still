// Quits the test copy started by scripts/test-app.ps1 (through its DevTools port).
//   node scripts/quit-test-app.mjs
import { chromium } from "@playwright/test";

const browser = await chromium.connectOverCDP("http://127.0.0.1:9223").catch(() => null);
if (!browser) {
  console.log("No test copy is running.");
  process.exit(0);
}
const page = browser.contexts()[0]?.pages().find((p) => !new URL(p.url()).search);
await page?.evaluate(() => window.__TAURI_INTERNALS__.invoke("quit")).catch(() => {});
console.log("Test copy closed.");
