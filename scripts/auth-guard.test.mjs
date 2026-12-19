import assert from "node:assert/strict";
import { chromium } from "playwright";
import { outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const server = await serveStatic(outDir, 4195);
const browser = await chromium.launch();

const pageErrors = [];
const consoleErrors = [];

const page = await (
  await browser.newContext({ viewport: { width: 1280, height: 800 } })
).newPage();

page.on("pageerror", (err) => pageErrors.push(String(err)));
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});

await page.route("**/api/0/list", async (route) => {
  await route.fulfill({ status: 401, body: "Unauthorized" });
});
await page.route("**/api/0/last", async (route) => {
  await route.fulfill({ status: 401, body: "Unauthorized" });
});

await page.goto("http://127.0.0.1:4195/", {
  waitUntil: "load",
  timeout: 60_000,
});
await waitForMap(page);
await page.waitForSelector("[data-auth-expired-banner]", { timeout: 30_000 });

const href = await page
  .locator("[data-auth-expired-banner] a")
  .first()
  .getAttribute("href");
assert.ok(href?.includes("/auth/"), "banner links to Authelia");
assert.ok(href?.includes("rd="), "banner includes return URL");

assert.equal(pageErrors.length, 0, `pageerror: ${pageErrors.join("; ")}`);
const bad = consoleErrors.filter(
  (t) =>
    !t.includes("Failed to load resource") &&
    !t.includes("401") &&
    !t.includes("WebSocket connection") &&
    !t.includes("ws/last"),
);
assert.equal(bad.length, 0, `console.error: ${bad.join("; ")}`);

console.log("auth-guard test passed");
await browser.close();
server.close();