import assert from "node:assert/strict";
import { chromium } from "playwright";
import { outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const server = await serveStatic(outDir, 4176);
const base = "http://127.0.0.1:4176/?mock=1";

function parseQuery(url) {
  return Object.fromEntries(new URL(url).searchParams.entries());
}

const browser = await chromium.launch();
const page = await (
  await browser.newContext({ viewport: { width: 1280, height: 800 } })
).newPage();

await page.goto(base, { waitUntil: "load", timeout: 60_000 });
await waitForMap(page);

const firstPerson = page
  .getByRole("listbox", { name: "People" })
  .getByRole("option")
  .first();
await firstPerson.click();

await page.waitForFunction(() =>
  Boolean(new URL(window.location.href).searchParams.get("p")),
);

const personKey = await page.getAttribute("[data-url-person]", "data-url-person");
assert.ok(personKey, "person selected in app");

const q0 = parseQuery(page.url());
assert.equal(q0.mock, "1");
assert.ok(q0.p);
assert.equal(q0.r, undefined, "today omits r param");

await page.getByRole("button", { name: "Yesterday–Today" }).click();
await page.waitForFunction(
  () => new URL(window.location.href).searchParams.get("r") === "yesterday-today",
);

await page.getByRole("button", { name: "7d–Today" }).click();
await page.waitForFunction(
  () => new URL(window.location.href).searchParams.get("r") === "7d-today",
);

await page.getByRole("button", { name: "Today", exact: true }).click();
await page.waitForFunction(
  () => !new URL(window.location.href).searchParams.has("r"),
);

await page.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });
const timelineBtn = page.locator(".fmt-timeline-selectable").first();
await timelineBtn.click();

await page.waitForFunction(() =>
  Boolean(new URL(window.location.href).searchParams.get("s")),
);
const savedUrl = page.url();
const saved = parseQuery(savedUrl);
assert.ok(saved.p);
assert.ok(saved.s);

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
await page.locator('[data-timeline-selected="true"]').waitFor();

console.log("url-state tests passed");
await browser.close();
server.close();