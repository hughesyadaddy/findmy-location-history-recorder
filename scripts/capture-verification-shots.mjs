import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { outDir, serveStatic, waitForMap } from "./test-helpers.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const shotDir = path.join(__dirname, "../docs/screenshots");

const server = await serveStatic(outDir, 4196);
await mkdir(shotDir, { recursive: true });

const browser = await chromium.launch();

const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const desktopPage = await desktop.newPage();
await desktopPage.goto("http://127.0.0.1:4196/?mock=1", {
  waitUntil: "load",
  timeout: 60_000,
});
await waitForMap(desktopPage);
await desktopPage.getByRole("listbox", { name: "People" }).getByRole("option").first().click();
await desktopPage.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });
await desktopPage.waitForTimeout(2500);
const desktopShot = path.join(shotDir, "desktop-person-history-map.png");
await desktopPage.screenshot({ path: desktopShot, fullPage: false });

const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
const mobilePage = await mobile.newPage();
await mobilePage.goto("http://127.0.0.1:4196/?mock=1&p=friend01%2Ffindmy", {
  waitUntil: "load",
  timeout: 60_000,
});
await mobilePage.evaluate(() => sessionStorage.setItem("fmt-sheet-snap-v1", "half"));
await mobilePage.reload({ waitUntil: "load" });
await waitForMap(mobilePage);
await mobilePage.waitForSelector('[data-history-ready="true"]', { timeout: 60_000 });
await mobilePage.waitForTimeout(1500);
const mobileShot = path.join(shotDir, "mobile-bottom-sheet-person.png");
await mobilePage.screenshot({ path: mobileShot, fullPage: false });

const artifactsDir = "/opt/cursor/artifacts";
await mkdir(artifactsDir, { recursive: true });
await import("node:fs/promises").then(({ copyFile }) =>
  Promise.all([
    copyFile(desktopShot, path.join(artifactsDir, "desktop-person-history-map.png")),
    copyFile(mobileShot, path.join(artifactsDir, "mobile-bottom-sheet-person.png")),
  ]),
);

console.log("wrote verification screenshots to docs/screenshots/ and /opt/cursor/artifacts/");
await browser.close();
server.close();