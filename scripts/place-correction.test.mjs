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
  ".css": "text/css",
  ".png": "image/png",
};

function serve(dir, port) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      let urlPath = req.url?.split("?")[0] ?? "/";
      if (urlPath.endsWith("/")) urlPath += "index.html";
      try {
        const data = await readFile(path.join(dir, urlPath));
        res.writeHead(200, {
          "Content-Type": MIME[path.extname(urlPath)] ?? "application/octet-stream",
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
  await page.waitForSelector("[data-map-ready='true']", { timeout: 90_000 });
  await page.waitForTimeout(1200);
}

const server = await serve(outDir, 4188);
const browser = await chromium.launch();
const page = await (
  await browser.newContext(devices["iPhone 15"])
).newPage();

await page.goto(
  "http://127.0.0.1:4188/?mock=1&p=friend01%2Ffindmy&h=today",
  { waitUntil: "load", timeout: 60_000 },
);
await page.evaluate(() => sessionStorage.setItem("fmt-sheet-snap-v1", "half"));
await page.reload({ waitUntil: "load" });
await waitForMap(page);
await page.waitForFunction(
  () =>
    document.querySelector("[data-history-ready]")?.getAttribute("data-history-ready") ===
    "true",
  { timeout: 60_000 },
);
await page.waitForTimeout(2000);

const fixBtn = page.getByRole("button", { name: "Correct place" }).first();
await fixBtn.scrollIntoViewIfNeeded();
await fixBtn.click();
await page.getByText("Nearby venues").waitFor({ timeout: 15_000 });
await page.getByRole("button", { name: /Vibe Fitness BQE/ }).click();

await page.waitForFunction(() => {
  const text = document.body.innerText;
  return text.includes("Vibe Fitness BQE") && /gym/i.test(text);
});

const tileText = await page.locator("[data-timeline-key^='stop:']").first().innerText();
assert.match(tileText, /Vibe Fitness BQE/);

await browser.close();
server.close();
console.log("place-correction test passed");