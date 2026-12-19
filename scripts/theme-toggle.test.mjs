import assert from "node:assert/strict";
import { chromium } from "playwright";
import { outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const FMT_LAYERS = [
  "fmt-hotspots-heatmap",
  "fmt-stops-dwell-heatmap",
  "fmt-trips-selected-glow",
  "fmt-trips-line",
  "fmt-trips-arrows",
  "fmt-gaps-line",
  "fmt-gaps-labels",
  "fmt-gaps-selected-glow",
  "fmt-breadcrumbs",
  "fmt-stops-bubble",
  "fmt-stops-selected-ring",
  "fmt-stops-labels",
];

const server = await serveStatic(outDir, 4196);
const base = "http://127.0.0.1:4196";

async function setThemePreference(page, mode) {
  await page.evaluate((m) => {
    localStorage.setItem("fmt-theme", m);
    const dark =
      m === "dark" ||
      (m === "system" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, mode);
}

async function readMapSnapshot(page) {
  return page.evaluate((layerIds) => {
    const map = window.__fmtMapInstance;
    if (!map) return null;
    const center = map.getCenter();
    return {
      styleName: map.getStyle().name ?? "",
      zoom: map.getZoom(),
      center: [center.lng, center.lat],
      layers: layerIds.map((id) => Boolean(map.getLayer(id))),
      stopAvatars: document.querySelectorAll(
        '[data-testid="history-stop-avatar"]',
      ).length,
    };
  }, FMT_LAYERS);
}

async function waitForHistoryLayers(page) {
  await page.waitForSelector('[data-history-ready="true"]', {
    timeout: 60_000,
  });
  await page.waitForFunction(
    (layerIds) => {
      const map = window.__fmtMapInstance;
      if (!map) return false;
      return layerIds.every((id) => Boolean(map.getLayer(id)));
    },
    FMT_LAYERS,
    { timeout: 60_000 },
  );
}

async function pinMapForThemeTest(page) {
  await page.waitForFunction(() => {
    const map = window.__fmtMapInstance;
    return Boolean(map?.loaded() && map.isStyleLoaded());
  });
  await page.evaluate(() => {
    const map = window.__fmtMapInstance;
    if (!map) return;
    map.setZoom(13.631, { duration: 0 });
    const c = map.getCenter();
    window.__fmtMapMarker = map;
    window.__fmtSnapshotBefore = {
      zoom: map.getZoom(),
      center: [c.lng, c.lat],
    };
  });
  await page.waitForTimeout(200);
}

const consoleErrors = [];
const browser = await chromium.launch({
  args: ["--disable-dev-shm-usage", "--disable-gpu", "--no-sandbox"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  colorScheme: "light",
});
const page = await context.newPage();
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});
page.on("pageerror", (err) => consoleErrors.push(String(err)));

await page.goto(`${base}/?mock=1&p=friend01/findmy`, {
  waitUntil: "load",
  timeout: 60_000,
});
await setThemePreference(page, "light");
await page.reload({ waitUntil: "load" });
await waitForMap(page);
await waitForHistoryLayers(page);
await pinMapForThemeTest(page);

const directLayers = await readMapSnapshot(page);
assert.ok(directLayers, "map instance after direct ?p= load");
assert.equal(
  directLayers.layers.every(Boolean),
  true,
  "direct URL must mount all fmt-* history layers",
);
assert.ok(directLayers.stopAvatars > 0, "stop face markers on direct URL load");

const themeBtn = page.getByRole("button", {
  name: /Theme: light\. Switch to dark/i,
});
await themeBtn.click();
await page.waitForFunction(
  () =>
    document.querySelector("[data-theme-mode]")?.getAttribute("data-theme-mode") ===
    "dark",
  { timeout: 15_000 },
);
await page.waitForFunction(
  (layerIds) => {
    const map = window.__fmtMapInstance;
    return map && layerIds.every((id) => Boolean(map.getLayer(id)));
  },
  FMT_LAYERS,
  { timeout: 30_000 },
);

const afterDark = await page.evaluate((layerIds) => {
  const map = window.__fmtMapInstance;
  const before = window.__fmtSnapshotBefore;
  const center = map.getCenter();
  return {
    sameMap: map === window.__fmtMapMarker,
    zoom: map.getZoom(),
    center: [center.lng, center.lat],
    layersOk: layerIds.every((id) => Boolean(map.getLayer(id))),
    before,
  };
}, FMT_LAYERS);
assert.equal(afterDark.sameMap, true, "theme toggle must not recreate MapLibre instance");
assert.equal(afterDark.layersOk, true, "layers after dark toggle");
assert.ok(
  Math.abs(afterDark.zoom - afterDark.before.zoom) < 0.02,
  `zoom preserved (was ${afterDark.before.zoom}, now ${afterDark.zoom})`,
);
assert.ok(
  Math.abs(afterDark.center[0] - afterDark.before.center[0]) < 0.0005 &&
    Math.abs(afterDark.center[1] - afterDark.before.center[1]) < 0.0005,
  "center preserved after dark toggle",
);

await page
  .getByRole("button", { name: /Theme: dark\. Switch to system/i })
  .click();
await page.waitForFunction(
  () =>
    document.querySelector("[data-theme-mode]")?.getAttribute("data-theme-mode") ===
    "light",
  { timeout: 15_000 },
);
await page.waitForFunction(
  (layerIds) => {
    const map = window.__fmtMapInstance;
    return map && layerIds.every((id) => Boolean(map.getLayer(id)));
  },
  FMT_LAYERS,
  { timeout: 30_000 },
);

const afterLight = await page.evaluate((layerIds) => {
  const map = window.__fmtMapInstance;
  const before = window.__fmtSnapshotBefore;
  return {
    sameMap: map === window.__fmtMapMarker,
    zoom: map.getZoom(),
    layersOk: layerIds.every((id) => Boolean(map.getLayer(id))),
    before,
  };
}, FMT_LAYERS);
assert.equal(
  afterLight.sameMap,
  true,
  "second theme toggle must keep same MapLibre instance",
);
assert.equal(
  afterLight.layersOk,
  true,
  "layers after returning to light",
);
assert.ok(
  Math.abs(afterLight.zoom - afterLight.before.zoom) < 0.02,
  "zoom preserved after light restore",
);

assert.equal(
  consoleErrors.length,
  0,
  `expected no console errors, got: ${consoleErrors.join("; ")}`,
);

console.log("theme-toggle test passed");
await browser.close();
server.close();