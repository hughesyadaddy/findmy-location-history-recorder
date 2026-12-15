import { createServer } from "http";
import { readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { chromium, devices } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, "../out");
const shotsDir = path.join(__dirname, "../docs/screenshots");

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
  await page.waitForSelector(".maplibregl-canvas", { timeout: 60_000 });
  await page.waitForSelector("[data-map-ready='true']", { timeout: 90_000 });
  await page.waitForTimeout(2000);
}

const AVERY_KEY = encodeURIComponent("friend01/findmy");
const server = await serve(outDir, 4173);
const base = "http://127.0.0.1:4173/?mock=1";

const desktop = await chromium.launch();
const page = await desktop.newPage({ viewport: { width: 1440, height: 900 } });

await page.goto(base, { waitUntil: "load", timeout: 60_000 });
await waitForMap(page);
await page.getByRole("listbox", { name: "People" }).waitFor({ timeout: 30_000 });

await page.screenshot({
  path: path.join(shotsDir, "desktop-live-zoomed-out.png"),
});

await page.getByRole("button", { name: "Fit all" }).click();
await page.waitForTimeout(1200);

const canvas = page.locator(".maplibregl-canvas").first();
const box = await canvas.boundingBox();
if (box) {
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.45);
  for (let i = 0; i < 5; i++) {
    await page.mouse.wheel(0, -500);
    await page.waitForTimeout(350);
  }
}
await page.waitForTimeout(800);
await page.screenshot({
  path: path.join(shotsDir, "desktop-cluster-split.png"),
});

await page.goto(`${base}&select=${AVERY_KEY}`, {
  waitUntil: "load",
  timeout: 60_000,
});
await waitForMap(page);
await page.waitForSelector("text=Avery Rivera", { timeout: 30_000 });
await page.waitForTimeout(600);
await page.screenshot({
  path: path.join(shotsDir, "desktop-profile.png"),
});

await page.goto(`${base}&select=${AVERY_KEY}&view=history`, {
  waitUntil: "load",
  timeout: 60_000,
});
await waitForMap(page);
await page.waitForSelector("[data-history-ready='true']", { timeout: 60_000 });
await page.waitForTimeout(800);
await page.getByRole("button", { name: /Play/ }).click();
await page.waitForTimeout(1800);
await page.screenshot({
  path: path.join(shotsDir, "desktop-history-timeline.png"),
});

await page.emulateMedia({ colorScheme: "dark" });
await page.evaluate(() => {
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .dispatchEvent(new Event("change"));
});
await page.waitForTimeout(5000);
await page.screenshot({
  path: path.join(shotsDir, "desktop-dark-mode.png"),
});

await desktop.close();

const iphone = devices["iPhone 13"];
const mobile = await chromium.launch();
const mpage = await mobile.newPage({ ...iphone });
await mpage.emulateMedia({ colorScheme: "light" });
await mpage.goto(base, { waitUntil: "load", timeout: 60_000 });
await waitForMap(mpage);
await mpage.waitForTimeout(1200);
await mpage.screenshot({
  path: path.join(shotsDir, "mobile-bottom-sheet.png"),
});

await mobile.close();
server.close();

console.log("Screenshots written to", shotsDir);