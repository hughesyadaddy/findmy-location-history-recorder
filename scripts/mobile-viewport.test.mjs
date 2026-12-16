import assert from "node:assert/strict";
import { createServer } from "http";
import { readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { chromium, devices } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, "../out");

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

function serve(dir, port) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      let urlPath = req.url?.split("?")[0] ?? "/";
      if (urlPath.endsWith("/")) urlPath += "index.html";
      const filePath = path.join(dir, urlPath);
      try {
        const data = await readFile(filePath);
        const ext = path.extname(filePath);
        res.writeHead(200, {
          "Content-Type": MIME[ext] ?? "application/octet-stream",
        });
        res.end(data);
      } catch {
        try {
          const data = await readFile(path.join(dir, "index.html"));
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end(data);
        } catch {
          res.writeHead(404);
          res.end("Not found");
        }
      }
    });
    server.listen(port, () => resolve(server));
  });
}

async function waitForMap(page) {
  await page.waitForSelector("#fmt-map-container .maplibregl-canvas", {
    timeout: 60_000,
  });
  await page.waitForSelector("[data-map-ready='true']", { timeout: 90_000 });
  await page.waitForTimeout(1500);
}

const server = await serve(outDir, 4175);
const base = "http://127.0.0.1:4175/?mock=1";

const cases = [
  { name: "iPhone 15", device: devices["iPhone 15"] },
  {
    name: "Pixel 7",
    device: {
      viewport: { width: 412, height: 915 },
      userAgent:
        "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36",
      deviceScaleFactor: 2.625,
      isMobile: true,
      hasTouch: true,
    },
  },
];

for (const { name, device } of cases) {
  const browser = await chromium.launch();
  const context = await browser.newContext(device);
  const page = await context.newPage();
  await page.goto(base, { waitUntil: "load", timeout: 60_000 });
  await page.evaluate(() => sessionStorage.removeItem("fmt-sheet-snap-v1"));
  await page.reload({ waitUntil: "load" });
  await waitForMap(page);

  const meta = await page.locator('meta[name="viewport"]').getAttribute("content");
  assert.ok(meta?.includes("maximum-scale=1"), `${name}: viewport locks scale`);
  assert.ok(
    meta?.includes("user-scalable=no") || meta?.includes("user-scalable=0"),
    `${name}: user-scalable false`,
  );

  const scale = await page.evaluate(() => window.visualViewport?.scale ?? 1);
  assert.ok(scale <= 1.01, `${name}: visualViewport.scale starts at 1 (${scale})`);

  const zoom0 = await page.evaluate(() => window.__fmtMapInstance?.getZoom() ?? 0);
  await page.evaluate(() => {
    window.__fmtMapInstance?.zoomIn({ duration: 0 });
  });
  const mapZoom = await page.evaluate(() => {
    const map = window.__fmtMapInstance;
    return map ? map.getZoom() : null;
  });
  assert.ok(mapZoom > zoom0, `${name}: map zoomIn works (${zoom0} → ${mapZoom})`);

  const sheet = page.locator("[data-sheet-snap]").first();
  await sheet.waitFor({ timeout: 10_000 });

  await page.getByRole("button", { name: "Minimize panel" }).click();
  await page.waitForFunction(
    () => document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") === "minimized",
  );
  const minH = await sheet.getAttribute("data-sheet-height-px");
  assert.ok(Number(minH) < 120, `${name}: minimized height slim (${minH}px)`);

  await page.getByRole("button", { name: "Expand panel" }).click();
  await page.waitForFunction(
    () => document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") === "half",
  );

  await page.getByLabel("Drag to resize panel").click();
  await page.waitForFunction(
    () => document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") === "minimized",
  );

  await page.getByLabel("Drag to resize panel").click();
  await page.waitForFunction(
    () => document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") === "half",
  );

  const mapCanvas = page.locator("#fmt-map-container .maplibregl-canvas");
  const box = await mapCanvas.boundingBox();
  assert.ok(box, `${name}: map canvas box`);
  const cx = box.x + box.width * 0.15;
  const cy = box.y + box.height * 0.15;
  await page.mouse.click(cx, cy);
  await page.waitForFunction(
    () => document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") === "minimized",
  );

  await page.getByLabel("Drag to resize panel").click();
  await page.waitForFunction(
    () => document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") === "half",
  );

  assert.equal(await sheet.getAttribute("data-sheet-snap"), "half", `${name}: half before map pan`);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 80, cy + 60, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  assert.equal(
    await sheet.getAttribute("data-sheet-snap"),
    "minimized",
    `${name}: map pan minimizes sheet`,
  );

  await page.goto(`${base}&p=friend01%2Ffindmy&h=today`, {
    waitUntil: "load",
    timeout: 60_000,
  });
  await page.evaluate(() => sessionStorage.setItem("fmt-sheet-snap-v1", "half"));
  await page.reload({ waitUntil: "load" });
  await waitForMap(page);
  await page.waitForFunction(
    () =>
      document.querySelector("[data-history-ready]")?.getAttribute("data-history-ready") ===
      "true",
    { timeout: 60_000 },
  );
  await page.waitForFunction(
    () =>
      document.querySelector("[data-sheet-snap]")?.getAttribute("data-sheet-snap") ===
      "half",
  );
  await page.locator(".fmt-timeline-selectable").first().click();
  await page.waitForFunction(() =>
    Boolean(new URL(window.location.href).searchParams.get("s")),
  );
  await page.waitForTimeout(2000);
  assert.equal(
    await sheet.getAttribute("data-sheet-snap"),
    "half",
    `${name}: programmatic fit after row select keeps half sheet`,
  );

  const bodyTouch = await page.evaluate(() =>
    getComputedStyle(document.body).touchAction,
  );
  assert.match(bodyTouch, /pan-x|pan-y/, `${name}: body touch-action pan`);

  const mapTouch = await page.evaluate(() =>
    getComputedStyle(document.querySelector("#fmt-map-container")).touchAction,
  );
  assert.equal(mapTouch, "none", `${name}: map touch-action none`);

  console.log(`OK ${name}`);
  await browser.close();
}

server.close();
console.log("mobile-viewport tests passed");