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
  await page.waitForSelector("[data-map-ready='true']", { timeout: 90_000 });
  await page.waitForTimeout(2000);
}

const server = await serve(outDir, 4176);
const base = "http://127.0.0.1:4176/?mock=1";

const browser = await chromium.launch();
const ctx = await browser.newContext(devices["iPhone 15"]);
const page = await ctx.newPage();

await page.goto(base, { waitUntil: "load", timeout: 60_000 });
await waitForMap(page);

await page.getByRole("button", { name: "Minimize panel" }).click();
await page.waitForTimeout(800);
await page.screenshot({
  path: path.join(artifactsDir, "mobile-sheet-minimized.png"),
});

await page.getByRole("button", { name: "Expand panel" }).click();
await page.waitForTimeout(800);
await page.screenshot({
  path: path.join(artifactsDir, "mobile-sheet-half.png"),
});

await page.locator("[data-sheet-snap]").first().evaluate((el) => {
  el.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, clientY: 800 }),
  );
});
const dragHandle = page.getByLabel("Drag to resize panel");
const box = await dragHandle.boundingBox();
if (box) {
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y - 420, { steps: 12 });
  await page.mouse.up();
}
await page.waitForTimeout(600);
await page.screenshot({
  path: path.join(artifactsDir, "mobile-sheet-full.png"),
});

await browser.close();
server.close();
console.log("mobile sheet screenshots saved to", artifactsDir);