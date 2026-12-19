import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const artifactDir =
  "/cursor/stores/bc-80c14401-17a8-53ab-b8b6-b4d20a265229/artifacts";
await mkdir(artifactDir, { recursive: true });

const server = await serveStatic(outDir, 4195);
const browser = await chromium.launch();

async function setTheme(page, mode) {
  await page.evaluate((m) => {
    localStorage.setItem("fmt-theme", m);
    const dark =
      m === "dark" ||
      (m === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, mode);
}

async function openPerson(page, mobile) {
  const search = page.getByRole("combobox", { name: "Search people" });
  await search.fill("Jose");
  await page.waitForTimeout(300);
  await search.press("Enter");
  await page.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });
  if (mobile) {
    await page.evaluate(() =>
      sessionStorage.setItem("fmt-sheet-snap-v1", "half"),
    );
    await page.reload({ waitUntil: "load" });
    await waitForMap(page);
    await page.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });
  }
  await page.waitForTimeout(1500);
}

const shots = [
  {
    file: "desktop-dark-person.png",
    viewport: { width: 1440, height: 900 },
    theme: "dark",
    person: true,
    mobile: false,
  },
  {
    file: "desktop-light-person.png",
    viewport: { width: 1440, height: 900 },
    theme: "light",
    person: true,
    mobile: false,
  },
  {
    file: "mobile-dark-person.png",
    viewport: { width: 390, height: 844 },
    theme: "dark",
    person: true,
    mobile: true,
  },
  {
    file: "mobile-light-overview.png",
    viewport: { width: 390, height: 844 },
    theme: "light",
    person: false,
    mobile: true,
  },
];

for (const shot of shots) {
  const context = await browser.newContext({
    viewport: shot.viewport,
    ...(shot.mobile ? { hasTouch: true, isMobile: true } : {}),
  });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4195/?mock=1", {
    waitUntil: "load",
    timeout: 60_000,
  });
  await setTheme(page, shot.theme);
  await page.reload({ waitUntil: "load" });
  await waitForMap(page);
  if (shot.person) {
    await openPerson(page, shot.mobile);
  } else if (shot.mobile) {
    await page.evaluate(() =>
      sessionStorage.setItem("fmt-sheet-snap-v1", "half"),
    );
    await page.reload({ waitUntil: "load" });
    await waitForMap(page);
    await page.waitForTimeout(1500);
  }
  await page.waitForFunction(
    () => {
      const map = window.__fmtMapInstance;
      return Boolean(map?.loaded() && map.areTilesLoaded());
    },
    { timeout: 90_000 },
  );
  const watermark = await page.evaluate(() =>
    /API KEY REQUIRED/i.test(document.body.innerText ?? ""),
  );
  if (watermark) {
    throw new Error(`${shot.file}: basemap API KEY REQUIRED watermark visible`);
  }
  await page.screenshot({
    path: path.join(artifactDir, shot.file),
    fullPage: false,
  });
  console.log(`saved ${shot.file}`);
  await context.close();
}

await browser.close();
server.close();
console.log("capture complete");