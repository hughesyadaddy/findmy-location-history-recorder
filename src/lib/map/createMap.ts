import * as maplibregl from "maplibre-gl";
import { apiUrl } from "@/lib/config";

let workerConfigured = false;

export function configureMapLibreWorker(): void {
  if (workerConfigured || typeof window === "undefined") return;
  const workerPath = apiUrl("/maplibre-gl-worker.js");
  maplibregl.setWorkerUrl(
    new URL(workerPath, window.location.origin).href,
  );
  workerConfigured = true;
}

export function createMap(
  container: HTMLElement,
  styleUrl: string,
): Promise<maplibregl.Map> {
  configureMapLibreWorker();

  const map = new maplibregl.Map({
    container,
    style: styleUrl,
    center: [-122.3321, 47.6062],
    zoom: 10,
    attributionControl: { compact: true },
    fadeDuration: 200,
  });

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

  return new Promise((resolve, reject) => {
    const onError = (e: maplibregl.ErrorEvent) => {
      console.error("MapLibre error:", e.error?.message ?? e);
    };
    map.on("error", onError);
    const timeout = setTimeout(
      () => reject(new Error("Map load timeout")),
      45_000,
    );
    map.once("load", () => {
      map.resize();
      map.once("idle", () => {
        clearTimeout(timeout);
        map.off("error", onError);
        container.dataset.mapReady = "true";
        resolve(map);
      });
    });
  });
}

/** Dev/CI check that OpenFreeMap style URL returns JSON. */
export async function verifyTileStyleReachable(
  styleUrl: string,
): Promise<boolean> {
  const res = await fetch(styleUrl, { mode: "cors" });
  if (!res.ok) return false;
  const json = (await res.json()) as { version?: number };
  return json.version === 8;
}