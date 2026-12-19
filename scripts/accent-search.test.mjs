import assert from "node:assert/strict";
import { chromium } from "playwright";
import { outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const server = await serveStatic(outDir, 4192);

function headerSearch(page) {
  return page.getByRole("combobox", { name: "Search people" });
}

async function assertQueryMatches(page, query, label) {
  const search = headerSearch(page);
  await search.fill("");
  await search.fill(query);
  await page.waitForTimeout(400);
  const row = page.getByRole("option", { name: /José Müller/i });
  await row.first().waitFor({ state: "visible", timeout: 15_000 });
  assert.ok((await row.count()) >= 1, `${label}: "${query}" should match José Müller`);
}

const cases = [
  {
    name: "mobile",
    context: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
  {
    name: "desktop",
    context: { viewport: { width: 1440, height: 900 } },
  },
];

for (const { name, context } of cases) {
  const browser = await chromium.launch();
  const page = await (await browser.newContext(context)).newPage();
  await page.goto("http://127.0.0.1:4192/?mock=1", {
    waitUntil: "load",
    timeout: 60_000,
  });
  await waitForMap(page);
  if (name === "mobile") {
    await page.evaluate(() =>
      sessionStorage.setItem("fmt-sheet-snap-v1", "half"),
    );
    await page.reload({ waitUntil: "load" });
    await waitForMap(page);
  }

  for (const q of ["Jose", "jose", "José", "Muller"]) {
    await assertQueryMatches(page, q, name);
  }

  const search = headerSearch(page);
  await search.fill("Jose");
  await page.waitForTimeout(300);
  await search.press("ArrowDown");
  await search.press("Enter");

  await page.waitForFunction(() => {
    const p = new URL(window.location.href).searchParams.get("p");
    return Boolean(p && p.includes("friend"));
  });

  console.log(`accent-search OK ${name}`);
  await browser.close();
}

server.close();
console.log("accent-search tests passed");