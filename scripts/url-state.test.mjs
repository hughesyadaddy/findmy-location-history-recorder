import assert from "node:assert/strict";
import { createServer } from "http";
import { readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { chromium } from "playwright";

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
  await page.waitForTimeout(1200);
}

function parseQuery(url) {
  const u = new URL(url);
  return Object.fromEntries(u.searchParams.entries());
}

const server = await serve(outDir, 4176);
const base = "http://127.0.0.1:4176/?mock=1";

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
});
const page = await context.newPage();

await page.goto(base, { waitUntil: "load", timeout: 60_000 });
await waitForMap(page);

const firstPerson = page.getByRole("listbox", { name: "People" }).getByRole("option").first();
await firstPerson.click();

await page.waitForFunction(() => {
  const p = new URL(window.location.href).searchParams.get("p");
  return Boolean(p);
});

const personKey = await page.getAttribute("[data-url-person]", "data-url-person");
assert.ok(personKey, "person selected in app");

const q1 = parseQuery(page.url());
assert.equal(q1.mock, "1");
assert.ok(q1.p);
assert.ok(!q1.h, "profile view has no h");

await page.getByRole("button", { name: "View history" }).click();
await page.waitForFunction(() =>
  new URL(window.location.href).searchParams.has("h"),
);
assert.equal(parseQuery(page.url()).h, "today");

await page.getByRole("button", { name: "Yesterday" }).click();
await page.waitForFunction(
  () => new URL(window.location.href).searchParams.get("h") === "yesterday",
);

await page.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });
const timelineBtn = page.locator(".fmt-timeline-selectable").first();
await timelineBtn.click();

await page.waitForFunction(() =>
  Boolean(new URL(window.location.href).searchParams.get("s")),
);
const savedUrl = page.url();
const saved = parseQuery(savedUrl);
assert.equal(saved.h, "yesterday");
assert.ok(saved.s);
assert.ok(saved.p);

await page.locator('[data-timeline-selected="true"]').waitFor();

await page.reload({ waitUntil: "load" });
await waitForMap(page);
await page.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });

assert.equal(page.url(), savedUrl, "reload restores full URL");
await page.waitForFunction(
  (expected) =>
    document.querySelector("[data-url-person]")?.getAttribute("data-url-person") ===
    expected,
  personKey,
  { timeout: 60_000 },
);
assert.equal(
  await page.getAttribute("[data-url-person]", "data-url-person"),
  personKey,
);
await page.locator('[data-timeline-selected="true"]').waitFor();

console.log("OK url-state deep link");
await browser.close();
server.close();
console.log("url-state tests passed");