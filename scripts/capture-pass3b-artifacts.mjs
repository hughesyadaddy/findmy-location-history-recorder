import { createServer } from "http";
import { readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, "../out");
const artifactsDir = "/opt/cursor/artifacts";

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
        const data = await readFile(path.join(dir, "index.html"));
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(data);
      }
    });
    server.listen(port, () => resolve(server));
  });
}

async function waitForHistoryMap(page) {
  await page.waitForSelector(".maplibregl-canvas", { timeout: 60_000 });
  await page.waitForSelector("[data-map-ready='true']", { timeout: 90_000 });
  await page.waitForSelector("[data-history-ready='true']", { timeout: 60_000 });
  await page.waitForFunction(() => window.fmtMap?.focusHistoryTrack, null, {
    timeout: 30_000,
  });
}

async function focusAndVerify(page, zoom = 15.6) {
  const deadline = Date.now() + 90_000;
  let stats = null;
  while (Date.now() < deadline) {
    stats = await page.evaluate(async (z) => {
      const api = window.fmtMap;
      if (!api) return null;
      await api.waitMapIdle();
      api.focusHistoryTrack(z);
      await api.waitMapIdle();
      await new Promise((r) => setTimeout(r, 400));
      await api.waitMapIdle();
      return api.getHistoryRenderStats();
    }, zoom);
    if (
      stats &&
      stats.zoom >= 15 &&
      stats.lineFeatures > 0 &&
      stats.dotFeatures > 0 &&
      stats.labelFeatures > 0
    ) {
      return stats;
    }
    await page.waitForTimeout(800);
  }
  throw new Error(
    `History layers not visible: ${JSON.stringify(stats ?? { error: "no stats" })}`,
  );
}

const AVERY = encodeURIComponent("friend01/findmy");
const server = await serve(outDir, 4176);
const url = `http://127.0.0.1:4176/?mock=1&select=${AVERY}&view=history`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

await page.goto(url, { waitUntil: "load", timeout: 60_000 });
await waitForHistoryMap(page);
const stats = await focusAndVerify(page, 15.6);
console.log("Render stats:", stats);

await page.waitForSelector("[data-map-idle='true']", { timeout: 30_000 });
await page.waitForTimeout(500);
await page.screenshot({
  path: path.join(artifactsDir, "pass3b-history-labels.png"),
  fullPage: false,
});

const opened = await page.evaluate(() => window.fmtMap?.openFirstHistoryDotPopup());
if (!opened) throw new Error("No history dot popup opened");
await page.waitForSelector(".maplibregl-popup", { timeout: 10_000 });
await page.waitForTimeout(400);
await page.screenshot({
  path: path.join(artifactsDir, "pass3b-dot-popup.png"),
  fullPage: false,
});

await browser.close();
server.close();
console.log("Saved pass3b-history-labels.png and pass3b-dot-popup.png");