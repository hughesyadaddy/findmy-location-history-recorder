import assert from "node:assert/strict";
import { chromium } from "playwright";
import { assertFullyVisible, outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const VIEWPORT = { width: 390, height: 844 };

const server = await serveStatic(outDir, 4175);
const browser = await chromium.launch();
const page = await (
  await browser.newContext({
    viewport: VIEWPORT,
    hasTouch: true,
    isMobile: true,
  })
).newPage();

const base = "http://127.0.0.1:4175/?mock=1";
await page.goto(base, { waitUntil: "load", timeout: 60_000 });
await page.evaluate(() => sessionStorage.removeItem("fmt-sheet-snap-v1"));
await page.reload({ waitUntil: "load" });
await waitForMap(page);

const fontSizes = await page.evaluate(() => {
  const inputs = [...document.querySelectorAll("input, textarea, select")];
  return inputs.map((el) => parseFloat(getComputedStyle(el).fontSize));
});
for (const px of fontSizes) {
  assert.ok(px >= 16, `input font-size must be >= 16px (got ${px})`);
}

const sheet = page.locator("[data-sheet-snap]").first();
await sheet.waitFor({ timeout: 10_000 });

const handle = page.getByLabel("Drag to resize panel");
const box = await handle.boundingBox();
assert.ok(box, "handle bounding box");
const hx = box.x + box.width / 2;
const hy = box.y + box.height / 2;

await page.mouse.move(hx, hy);
await page.mouse.down();
await page.mouse.move(hx, hy - 420, { steps: 20 });
await page.mouse.up();
await page.waitForTimeout(500);
assert.equal(await sheet.getAttribute("data-sheet-snap"), "full", "drag up → full");

await page.getByRole("button", { name: "Minimize panel" }).click();
await page.waitForFunction(
  () =>
    document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") ===
    "minimized",
);
assert.equal(await sheet.getAttribute("data-sheet-snap"), "minimized", "full → bar");

await handle.click();
await page.waitForFunction(
  () =>
    document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") ===
    "half",
);

const mapCanvas = page.locator("#fmt-map-container .maplibregl-canvas");
const mapBox = await mapCanvas.boundingBox();
assert.ok(mapBox, "map canvas box");
const cx = mapBox.x + mapBox.width * 0.15;
const cy = mapBox.y + mapBox.height * 0.15;
await page.mouse.click(cx, cy);
await page.waitForFunction(
  () =>
    document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") ===
    "minimized",
);

await page.goto(`${base}&p=friend01%2Ffindmy`, {
  waitUntil: "load",
  timeout: 60_000,
});
await page.evaluate(() => sessionStorage.setItem("fmt-sheet-snap-v1", "half"));
await page.reload({ waitUntil: "load" });
await waitForMap(page);
await page.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });

const fixBtn = page.getByRole("button", { name: "Correct place" }).first();
await fixBtn.scrollIntoViewIfNeeded();
await fixBtn.click();

const dialog = page.locator("[data-place-correction-dialog]");
await dialog.waitFor({ timeout: 15_000 });
const dialogBox = await dialog.boundingBox();
assert.ok(
  assertFullyVisible(dialogBox, VIEWPORT),
  `Fix modal visible in viewport (${JSON.stringify(dialogBox)})`,
);

await page.getByPlaceholder("Place name").fill("Mobile Test Gym");
await page.getByRole("button", { name: "Save" }).click();
await page.waitForFunction(() => document.body.innerText.includes("Mobile Test Gym"));

console.log("mobile test passed");
await browser.close();
server.close();