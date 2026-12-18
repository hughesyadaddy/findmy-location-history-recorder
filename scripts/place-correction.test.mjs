import assert from "node:assert/strict";
import { chromium } from "playwright";
import {
  assertFullyVisible,
  outDir,
  serveStatic,
  waitForMap,
} from "./test-helpers.mjs";

const VIEWPORT = { width: 390, height: 844 };

const server = await serveStatic(outDir, 4188);
const browser = await chromium.launch();
const page = await (
  await browser.newContext({
    viewport: VIEWPORT,
    hasTouch: true,
    isMobile: true,
  })
).newPage();

await page.goto(
  "http://127.0.0.1:4188/?mock=1&p=friend01%2Ffindmy&h=today",
  { waitUntil: "load", timeout: 60_000 },
);
await page.evaluate(() => sessionStorage.setItem("fmt-sheet-snap-v1", "half"));
await page.reload({ waitUntil: "load" });
await waitForMap(page);
await page.waitForFunction(
  () =>
    document.querySelector("[data-history-ready]")?.getAttribute("data-history-ready") ===
    "true",
  { timeout: 60_000 },
);
await page.waitForTimeout(2000);

const fixBtn = page.getByRole("button", { name: "Correct place" }).first();
await fixBtn.scrollIntoViewIfNeeded();
await fixBtn.click();

const dialog = page.locator("[data-place-correction-dialog]");
await dialog.waitFor({ timeout: 15_000 });
await page.getByText("Nearby venues").waitFor({ timeout: 15_000 });

const box = await dialog.boundingBox();
assert.ok(
  assertFullyVisible(box, VIEWPORT),
  `picker must be fully visible at half sheet (box=${JSON.stringify(box)})`,
);

await page.getByRole("button", { name: /Vibe Fitness BQE/ }).click();

await page.waitForFunction(() => {
  const text = document.body.innerText;
  return text.includes("Vibe Fitness BQE") && /gym/i.test(text);
});

const tileText = await page.locator("[data-timeline-key^='stop:']").first().innerText();
assert.match(tileText, /Vibe Fitness BQE/);
assert.match(tileText, /✓/);

await browser.close();
server.close();
console.log("place-correction test passed");