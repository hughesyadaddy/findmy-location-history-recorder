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

async function waitForHistory(page) {
  await page.waitForSelector(".maplibregl-canvas", { timeout: 60_000 });
  await page.waitForSelector("[data-map-ready='true']", { timeout: 90_000 });
  await page.waitForSelector("[data-history-ready='true']", { timeout: 90_000 });
  await page.waitForTimeout(2500);
}

const server = await serve(outDir, 4174);
const base = "http://127.0.0.1:4174/?mock=1";

const desktop = await chromium.launch();
const page = await desktop.newPage({ viewport: { width: 1440, height: 900 } });

await page.goto(`${base}&select=${encodeURIComponent("friend01/findmy")}&view=history`, {
  waitUntil: "load",
  timeout: 60_000,
});
await waitForHistory(page);

const stopBtn = page
  .locator("button.fmt-timeline-selectable")
  .filter({ hasText: /^Stop · / })
  .first();
await stopBtn.click();
await page.waitForTimeout(1500);
await page.screenshot({
  path: path.join(artifactsDir, "history-selection-desktop-stop.png"),
});

const tripBtn = page
  .locator("button.fmt-timeline-selectable")
  .filter({ hasText: "Trip" })
  .first();
if (await tripBtn.count()) {
  await tripBtn.click();
  await page.waitForTimeout(1500);
  await page.screenshot({
    path: path.join(artifactsDir, "history-selection-desktop-trip.png"),
  });
} else {
  await page.getByRole("button", { name: "Yesterday" }).click();
  await waitForHistory(page);
  const tripBtn2 = page
    .locator("button.fmt-timeline-selectable")
    .filter({ hasText: "Trip" })
    .first();
  await tripBtn2.click({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({
    path: path.join(artifactsDir, "history-selection-desktop-trip.png"),
  });
}

const mobile = await chromium.launch();
const iphone = mobile.newContext(devices["iPhone 14"]);
const mpage = await (await iphone).newPage();

await mpage.goto(`${base}&select=${encodeURIComponent("friend01/findmy")}&view=history`, {
  waitUntil: "load",
  timeout: 60_000,
});
await waitForHistory(mpage);
await mpage
  .locator("button.fmt-timeline-selectable")
  .filter({ hasText: /^Stop · / })
  .first()
  .click();
await mpage.waitForTimeout(1500);
await mpage.screenshot({
  path: path.join(artifactsDir, "history-selection-mobile-stop.png"),
});

let mtrip = mpage
  .locator("button.fmt-timeline-selectable")
  .filter({ hasText: "Trip" })
  .first();
if (!(await mtrip.count())) {
  await mpage.getByRole("button", { name: "Yesterday" }).click();
  await waitForHistory(mpage);
  mtrip = mpage
    .locator("button.fmt-timeline-selectable")
    .filter({ hasText: "Trip" })
    .first();
}
await mtrip.click({ timeout: 15_000 });
await mpage.waitForTimeout(1500);
await mpage.screenshot({
  path: path.join(artifactsDir, "history-selection-mobile-trip.png"),
});

await desktop.close();
await mobile.close();
server.close();
console.log("Saved history selection screenshots to", artifactsDir);