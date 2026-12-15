import { createServer } from "http";
import { readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { chromium, devices } from "playwright";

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

async function waitForMap(page) {
  await page.waitForSelector(".maplibregl-canvas", { timeout: 60_000 });
  await page.waitForSelector("[data-map-ready='true']", { timeout: 90_000 });
  await page.waitForTimeout(1500);
}

async function panMap(page, dx, dy) {
  const canvas = page.locator(".maplibregl-canvas").first();
  const box = await canvas.boundingBox();
  if (!box) return;
  const cx = box.x + box.width * 0.42;
  const cy = box.y + box.height * 0.38;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy + dy, { steps: 24 });
  await page.mouse.up();
  await page.waitForTimeout(600);
}

async function zoomMap(page, amount) {
  const canvas = page.locator(".maplibregl-canvas").first();
  const box = await canvas.boundingBox();
  if (!box) return;
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.45;
  await page.mouse.move(cx, cy);
  for (let i = 0; i < amount; i++) {
    await page.mouse.wheel(0, -450);
    await page.waitForTimeout(180);
  }
  await page.waitForTimeout(600);
}

const AVERY = encodeURIComponent("friend01/findmy");
const server = await serve(outDir, 4175);
const base = "http://127.0.0.1:4175/?mock=1";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

await page.goto(base, { waitUntil: "load", timeout: 60_000 });
await waitForMap(page);
await page.screenshot({
  path: path.join(artifactsDir, "pass3-live-zoomed-out.png"),
});

await page.goto(`${base}&select=${AVERY}`, { waitUntil: "load", timeout: 60_000 });
await waitForMap(page);
await page.waitForTimeout(800);
await panMap(page, -220, 140);
await page.screenshot({
  path: path.join(artifactsDir, "pass3-person-after-pan.png"),
});

await page.goto(`${base}&select=${AVERY}&view=history`, {
  waitUntil: "load",
  timeout: 60_000,
});
await waitForMap(page);
await page.waitForSelector("[data-history-ready='true']", { timeout: 60_000 });
await page.waitForTimeout(2500);
await zoomMap(page, 12);
await page.waitForTimeout(3500);
await page.screenshot({
  path: path.join(artifactsDir, "pass3-history-time-labels.png"),
});

await browser.close();

const mobileBrowser = await chromium.launch();
const mpage = await mobileBrowser.newPage({ ...devices["iPhone 13"] });
await mpage.goto(base, { waitUntil: "load", timeout: 60_000 });
await waitForMap(mpage);
await mpage.waitForTimeout(1000);
await mpage.screenshot({
  path: path.join(artifactsDir, "pass3-mobile.png"),
});
await mobileBrowser.close();
server.close();

console.log("Pass-3 screenshots in", artifactsDir);