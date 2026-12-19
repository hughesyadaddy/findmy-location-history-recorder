import * as maplibregl from "maplibre-gl";
import { apiUrl, detectMockMode } from "@/lib/config";
import {
  ABYSS_FALLBACK_STYLE,
  CARTO_DARK_MATTER_RASTER,
  isStyleSpecification,
  NAUTICAL_DARK_STYLE_URL,
  resolveMapStyle,
} from "@/lib/map/style";

let workerConfigured = false;

export function configureMapLibreWorker(): void {
  if (workerConfigured || typeof window === "undefined") return;
  const workerPath = apiUrl("/maplibre-gl-worker.js");
  maplibregl.setWorkerUrl(new URL(workerPath, window.location.origin).href);
  workerConfigured = true;
}

async function loadStyleWithFallback(
  initial: string | maplibregl.StyleSpecification,
): Promise<string | maplibregl.StyleSpecification> {
  if (isStyleSpecification(initial)) return initial;
  const mock = detectMockMode();
  if (mock) return resolveMapStyle({ mock: true });

  try {
    const res = await fetch(initial, { mode: "cors" });
    if (!res.ok) throw new Error(`style HTTP ${res.status}`);
    const json = (await res.json()) as { version?: number };
    if (json.version !== 8) throw new Error("invalid style version");
    return initial;
  } catch {
    try {
      const carto = NAUTICAL_DARK_STYLE_URL;
      if (carto !== initial) {
        const res = await fetch(carto, { mode: "cors" });
        if (res.ok) {
          const json = (await res.json()) as { version?: number };
          if (json.version === 8) return carto;
        }
      }
    } catch {
      /* use raster / abyss */
    }
    return CARTO_DARK_MATTER_RASTER;
  }
}

export function createMap(
  container: HTMLElement,
  style?: string | maplibregl.StyleSpecification,
): Promise<maplibregl.Map> {
  configureMapLibreWorker();

  const stylePromise = loadStyleWithFallback(
    style ?? resolveMapStyle({ mock: detectMockMode() }),
  );

  return stylePromise.then(
    (resolvedStyle) =>
      new Promise((resolve, reject) => {
        const map = new maplibregl.Map({
          container,
          style: resolvedStyle,
          center: [-122.3321, 47.6062],
          zoom: 10,
          attributionControl: { compact: true },
          fadeDuration: 200,
        });

        map.addControl(
          new maplibregl.NavigationControl({ showCompass: false }),
          "bottom-right",
        );

        let settled = false;
        const settle = (m: maplibregl.Map) => {
          if (settled) return;
          settled = true;
          m.resize();
          m.once("idle", () => {
            container.dataset.mapReady = "true";
            resolve(m);
          });
        };

        const onError = (e: maplibregl.ErrorEvent) => {
          if (settled) return;
          const msg = e.error?.message ?? "";
          if (/could not be decoded|Failed to fetch|NetworkError/i.test(msg)) {
            try {
              map.setStyle(ABYSS_FALLBACK_STYLE);
              settle(map);
            } catch {
              reject(e.error ?? e);
            }
          }
        };

        map.on("error", onError);

        const timeout = setTimeout(() => {
          if (!settled) {
            try {
              map.setStyle(ABYSS_FALLBACK_STYLE);
              settle(map);
            } catch {
              reject(new Error("Map load timeout"));
            }
          }
        }, 45_000);

        map.once("load", () => {
          clearTimeout(timeout);
          map.off("error", onError);
          settle(map);
        });
      }),
  );
}