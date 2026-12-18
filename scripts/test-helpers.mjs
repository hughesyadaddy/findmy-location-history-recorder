import { createServer } from "http";
import { readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const outDir = path.join(__dirname, "../out");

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

export function serveStatic(dir, port) {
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

export async function waitForMap(page) {
  await page.waitForSelector("[data-map-ready='true']", { timeout: 90_000 });
  await page.waitForTimeout(1200);
}

/** Assert element box lies fully inside the page viewport. */
export function assertFullyVisible(box, viewport) {
  if (!box || !viewport) throw new Error("missing bounding box or viewport");
  if (box.x < 0 || box.y < 0) return false;
  if (box.x + box.width > viewport.width) return false;
  if (box.y + box.height > viewport.height) return false;
  return true;
}