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
        res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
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

const server = await serve(outDir, 4173);
const base = "http://127.0.0.1:4173/?mock=1";

const desktop = await chromium.launch();
const page = await desktop.newPage({ viewport: { width: 1400, height: 900 } });

await page.goto(base, { waitUntil: "load", timeout: 60_000 });
await page.waitForSelector(".maplibregl-canvas", { timeout: 60_000 });
await page.waitForTimeout(5000);

await page.screenshot({
  path: path.join(shotsDir, "desktop-live-zoomed-out.png"),
  fullPage: false,
});

await page.getByRole("button", { name: "Fit all" }).click();
await page.waitForTimeout(1500);

const mapCanvas = page.locator(".maplibregl-canvas").first();
if (await mapCanvas.count()) {
  const box = await mapCanvas.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, -400);
      await page.waitForTimeout(400);
    }
  }
}

await page.screenshot({
  path: path.join(shotsDir, "desktop-cluster-split.png"),
  fullPage: false,
});

await page.getByPlaceholder("Search by name…").fill("Avery");
await page.waitForTimeout(300);
await page.getByRole("option").first().click();
await page.waitForTimeout(2000);

await page.screenshot({
  path: path.join(shotsDir, "desktop-profile.png"),
  fullPage: false,
});

await page.getByRole("button", { name: "View history" }).click();
await page.waitForTimeout(3000);

await page.screenshot({
  path: path.join(shotsDir, "desktop-history-timeline.png"),
  fullPage: false,
});

await page.getByRole("button", { name: "Play" }).click();
await page.waitForTimeout(1000);

await desktop.close();

const iphone = devices["iPhone 13"];
const mobile = await chromium.launch();
const mpage = await mobile.newPage({ ...iphone });

await mpage.goto(base, { waitUntil: "load", timeout: 60_000 });
await mpage.waitForSelector(".maplibregl-canvas", { timeout: 60_000 });
await mpage.waitForTimeout(5000);

await mpage.screenshot({
  path: path.join(shotsDir, "mobile-bottom-sheet.png"),
  fullPage: false,
});

await mobile.close();
server.close();

console.log("Screenshots written to", shotsDir);