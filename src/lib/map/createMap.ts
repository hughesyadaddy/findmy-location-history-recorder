import * as maplibregl from "maplibre-gl";
import { apiUrl } from "@/lib/config";
import {
  OPENFREEMAP_FIORD_STYLE,
  resolveBasemapStyle,
  type ResolvedMapTheme,
} from "@/lib/map/style";

let workerConfigured = false;

export function configureMapLibreWorker(): void {
  if (workerConfigured || typeof window === "undefined") return;
  const workerPath = apiUrl("/maplibre-gl-worker.js");
  maplibregl.setWorkerUrl(new URL(workerPath, window.location.origin).href);
  workerConfigured = true;
}

export function createMap(
  container: HTMLElement,
  theme: ResolvedMapTheme = "dark",
): Promise<maplibregl.Map> {
  configureMapLibreWorker();
  const style = resolveBasemapStyle(theme);

  return new Promise((resolve, reject) => {
    const map = new maplibregl.Map({
      container,
      style,
      center: [-122.3321, 47.6062],
      zoom: 10,
      attributionControl: { compact: true },
      fadeDuration: 200,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "bottom-right",
    );

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      map.resize();
      map.once("idle", () => {
        container.dataset.mapReady = "true";
        resolve(map);
      });
    };

    map.once("load", finish);

    map.once("error", (e: maplibregl.ErrorEvent) => {
      if (settled || map.isStyleLoaded()) return;
      const msg = e.error?.message ?? "";
      if (/source|sprite|glyph/i.test(msg)) return;
      settled = true;
      try {
        map.setStyle(OPENFREEMAP_FIORD_STYLE);
        map.once("load", () => {
          container.dataset.mapReady = "true";
          resolve(map);
        });
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  });
}