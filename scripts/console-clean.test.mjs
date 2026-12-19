import assert from "node:assert/strict";
import { chromium } from "playwright";
import { outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const server = await serveStatic(outDir, 4193);

function isBenignConsoleError(text) {
  if (!text) return true;
  if (text.includes("Failed to load resource")) return true;
  if (text.includes("net::ERR_")) return true;
  if (text.includes("favicon")) return true;
  if (text.includes("#418")) return false;
  return false;
}

function isHydrationWarning(text) {
  return /#418|hydration|did not match/i.test(text);
}

async function auditViewport(name, context) {
  const errors = [];
  const pageErrors = [];

  const browser = await chromium.launch();
  const page = await (await browser.newContext(context)).newPage();

  page.on("console", (msg) => {
    const t = msg.text();
    if (isHydrationWarning(t)) errors.push(t);
    if (msg.type() === "error") {
      if (!isBenignConsoleError(t)) errors.push(t);
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });

  await page.goto("http://127.0.0.1:4193/?mock=1", {
    waitUntil: "load",
    timeout: 60_000,
  });
  await waitForMap(page);
  await page.waitForTimeout(1500);

  assert.equal(
    errors.length,
    0,
    `${name}: console.error count must be 0 (got: ${errors.join("; ")})`,
  );
  assert.equal(
    pageErrors.length,
    0,
    `${name}: pageerror count must be 0 (got: ${pageErrors.join("; ")})`,
  );

  console.log(`console-clean OK ${name}`);
  await browser.close();
}

await auditViewport("mobile-390x844", {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
await auditViewport("desktop-1440x900", {
  viewport: { width: 1440, height: 900 },
});

server.close();
console.log("console-clean tests passed");