import assert from "node:assert/strict";
import { chromium } from "playwright";
import { outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const server = await serveStatic(outDir, 4194);

async function assertNoApiKeyWatermark(page) {
  const bad = await page.evaluate(() => {
    const canvas = document.querySelector("#fmt-map-container canvas");
    if (!canvas) return "missing canvas";
    const text = document.body.innerText ?? "";
    if (/API KEY REQUIRED/i.test(text)) return "body text watermark";
    return null;
  });
  assert.equal(bad, null, `must not show basemap API key watermark (${bad})`);
}

async function assertMapTiles(page, basemapTileUrls) {
  await page.waitForFunction(
    () => {
      const map = window.__fmtMapInstance;
      return Boolean(map?.loaded() && map.areTilesLoaded());
    },
    { timeout: 90_000 },
  );
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const map = window.__fmtMapInstance;
        if (!map) {
          resolve(false);
          return;
        }
        map.once("idle", () => resolve(true));
        map.triggerRepaint();
      }),
  );
  await page.waitForTimeout(500);

  const stats = await page.evaluate(() => {
    const map = window.__fmtMapInstance;
    const style = map?.getStyle();
    const sources = style ? Object.keys(style.sources ?? {}) : [];
    const canvas = document.querySelector("#fmt-map-container canvas");
    return {
      sources,
      hasCanvas: Boolean(canvas && canvas.width > 0),
    };
  });
  assert.ok(stats.hasCanvas, "map canvas rendered");
  assert.ok(
    basemapTileUrls.length >= 4,
    `expected OpenFreeMap tile responses (got ${basemapTileUrls.length})`,
  );
  const colorStats = await page.evaluate(() => {
    const canvas = document.querySelector("#fmt-map-container canvas");
    const gl = canvas?.getContext("webgl") || canvas?.getContext("webgl2");
    if (!gl || !canvas) return { uniqueColors: 0 };
    const w = canvas.width;
    const h = canvas.height;
    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const colors = new Set();
    for (let i = 0; i < pixels.length; i += 8) {
      if (pixels[i + 3] === 0) continue;
      colors.add(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`);
    }
    return { uniqueColors: colors.size };
  });
  const minColors = colorStats.uniqueColors >= 50 ? 50 : 12;
  assert.ok(
    colorStats.uniqueColors >= minColors,
    `map canvas color diversity (got ${colorStats.uniqueColors}, tiles ${basemapTileUrls.length})`,
  );
  assert.ok(
    colorStats.uniqueColors >= 50 || basemapTileUrls.length >= 8,
    "real street tiles must load (colors or tile count)",
  );
}

async function assertNoHudOverlap(page) {
  const ok = await page.evaluate(() => {
    const header = document.querySelector("[data-testid='app-header']");
    const zoom = document.querySelector(".maplibregl-ctrl-zoom-in");
    if (!header) return false;
    const hb = header.getBoundingClientRect();
    const blocks = [zoom, ...document.querySelectorAll(".fmt-marker")].filter(
      Boolean,
    );
    for (const el of blocks) {
      const b = el.getBoundingClientRect();
      const overlap = !(
        b.right < hb.left ||
        b.left > hb.right ||
        b.bottom < hb.top ||
        b.top > hb.bottom
      );
      if (overlap) return false;
    }
    return true;
  });
  assert.ok(ok, "header must not overlap zoom or top markers");
}

async function assertNoClipping(page) {
  const metrics = await page.evaluate(() => {
    const header = document.querySelector("[data-testid='app-header']");
    const headerH = header?.getBoundingClientRect().height ?? 0;
    const pills = document.querySelector(".c2-segmented");
    const pillClip =
      pills && pills.scrollWidth > pills.clientWidth + 1 ? false : true;
    return { headerH, pillClip };
  });
  assert.ok(metrics.headerH < 72, `header height ${metrics.headerH}px`);
  assert.ok(metrics.pillClip, "range pills must not clip horizontally");
}

async function assertNoDuplicates(page) {
  const dup = await page.evaluate(() => {
    const searches = document.querySelectorAll(
      'input[role="combobox"], #people-search',
    );
    const mockInSheet = document.querySelector(
      "[data-testid='bottom-sheet'] [class*='Mock']",
    );
    const fitInSheet = document
      .querySelector("[data-testid='bottom-sheet']")
      ?.innerText.includes("Fit all");
    return {
      searchCount: searches.length,
      mockInSheet: Boolean(mockInSheet),
      fitInSheet: Boolean(fitInSheet),
    };
  });
  assert.equal(dup.searchCount, 1, "single search input");
  assert.equal(dup.mockInSheet, false, "no MOCK in bottom sheet");
  assert.equal(dup.fitInSheet, false, "no Fit all in bottom sheet");
}

for (const { name, viewport } of [
  { name: "desktop", viewport: { width: 1440, height: 900 } },
  { name: "mobile", viewport: { width: 390, height: 844 } },
]) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport,
    ...(name === "mobile"
      ? { hasTouch: true, isMobile: true }
      : {}),
  });
  const page = await context.newPage();
  const basemapTileUrls = [];
  page.on("response", (res) => {
    const url = res.url();
    if (
      url.includes("openfreemap.org") &&
      (url.includes(".pbf") || url.includes("tiles")) &&
      res.status() === 200
    ) {
      basemapTileUrls.push(url);
    }
  });

  await page.goto("http://127.0.0.1:4194/?mock=1", {
    waitUntil: "load",
    timeout: 60_000,
  });
  if (name === "mobile") {
    await page.evaluate(() =>
      sessionStorage.setItem("fmt-sheet-snap-v1", "half"),
    );
    await page.reload({ waitUntil: "load" });
  }
  await waitForMap(page);
  await page.waitForTimeout(3500);

  await assertMapTiles(page, basemapTileUrls);
  await assertNoApiKeyWatermark(page);
  await assertNoDuplicates(page);
  await assertNoClipping(page);

  const search = page.getByRole("combobox", { name: "Search people" });
  await search.fill("Jose");
  await page.waitForTimeout(250);
  await search.press("Enter");
  await page.waitForFunction(() => {
    const p = new URL(window.location.href).searchParams.get("p");
    return Boolean(p && p.includes("friend"));
  });

  await page.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  if (name === "desktop") {
    await assertNoHudOverlap(page);
  }

  const personUrl = page.url();
  await page.reload({ waitUntil: "load" });
  await waitForMap(page);
  await page.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });
  assert.equal(page.url(), personUrl);
  const peopleVisible = await page
    .getByRole("listbox", { name: "People" })
    .isVisible()
    .catch(() => false);
  assert.equal(peopleVisible, false, "reload with ?p= must not show overview list");

  console.log(`visual-regression OK ${name}`);
  await browser.close();
}

server.close();
console.log("visual-regression tests passed");