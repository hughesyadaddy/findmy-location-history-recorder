import assert from "node:assert/strict";
import { chromium } from "playwright";
import { outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const server = await serveStatic(outDir, 4194);
const browser = await chromium.launch();
const page = await (
  await browser.newContext({ viewport: { width: 1440, height: 900 } })
).newPage();

await page.addInitScript(() => {
  localStorage.setItem("fmt-theme", "dark");
  document.documentElement.dataset.theme = "dark";
});

await page.goto("http://127.0.0.1:4194/?mock=1", {
  waitUntil: "load",
  timeout: 60_000,
});
await waitForMap(page);

await page
  .getByRole("listbox", { name: "People" })
  .getByRole("option")
  .first()
  .click();

await page.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });
await page.waitForTimeout(2500);

const debug = await page.evaluate(() => {
  const d = window.__FMT_MAP_DEBUG__;
  if (!d) return null;
  return {
    tripLineColor: d.tripLineColor,
    hasHotspotLayer: d.hasHotspotLayer(),
    hasTripLineLayer: d.hasTripLineLayer(),
    hasBreadcrumbLayer: d.hasBreadcrumbLayer(),
    hasHeatmapLayer: d.hasHeatmapLayer(),
  };
});
assert.ok(debug, "map debug hook present in mock mode");
assert.equal(debug.tripLineColor, "#38BDF8", "sea-trials travel line color");
assert.ok(debug.hasHotspotLayer, "hotspot heatmap layer present");
assert.ok(debug.hasHeatmapLayer, "heatmap layer present");
assert.ok(debug.hasTripLineLayer, "trip line layer present");
assert.equal(debug.hasBreadcrumbLayer, true, "breadcrumb dots along track");

console.log("map-hotspots test passed");
await browser.close();
server.close();