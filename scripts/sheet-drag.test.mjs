import assert from "node:assert/strict";
import { chromium } from "playwright";
import { assertFullyVisible, outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const VIEWPORT = { width: 390, height: 844 };

const server = await serveStatic(outDir, 4191);
const browser = await chromium.launch();
const page = await (
  await browser.newContext({
    viewport: VIEWPORT,
    hasTouch: true,
    isMobile: true,
  })
).newPage();

await page.goto("http://127.0.0.1:4191/?mock=1", {
  waitUntil: "load",
  timeout: 60_000,
});
await page.evaluate(() => sessionStorage.setItem("fmt-sheet-snap-v1", "half"));
await page.reload({ waitUntil: "load" });
await waitForMap(page);

const sheet = page.locator("[data-sheet-snap]").first();
await page.waitForFunction(
  () =>
    document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") ===
    "half",
);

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

let snap = await sheet.getAttribute("data-sheet-snap");
let heightPx = Number(await sheet.getAttribute("data-sheet-height-px"));
assert.equal(snap, "full", `drag up → full (got ${snap})`);
assert.ok(heightPx > 650, `full height > 650px (got ${heightPx})`);

await page.waitForTimeout(300);
snap = await sheet.getAttribute("data-sheet-snap");
assert.equal(snap, "full", "stays at full after drag release");

const handleBox2 = await handle.boundingBox();
assert.ok(handleBox2, "handle box after full");
const hx2 = handleBox2.x + handleBox2.width / 2;
const hy2 = handleBox2.y + handleBox2.height / 2;
await page.mouse.move(hx2, hy2);
await page.mouse.down();
await page.mouse.move(hx2, hy2 + 600, { steps: 30 });
await page.mouse.up();
await page.waitForTimeout(500);

snap = await sheet.getAttribute("data-sheet-snap");
heightPx = Number(await sheet.getAttribute("data-sheet-height-px"));
assert.equal(snap, "minimized", `drag down → bar/minimized (got ${snap})`);
assert.ok(heightPx < 140, `bar height < 140px (got ${heightPx})`);

await page.waitForTimeout(300);
assert.equal(await sheet.getAttribute("data-sheet-snap"), "minimized", "stays at bar");

await handle.click();
await page.waitForFunction(
  () =>
    document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") ===
    "half",
);
assert.equal(await sheet.getAttribute("data-sheet-snap"), "half", "handle tap → half");

console.log("sheet-drag test passed");
await browser.close();
server.close();