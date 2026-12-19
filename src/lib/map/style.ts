import type { StyleSpecification } from "maplibre-gl";
import { C2_ABYSS, C2_NAVY } from "@/lib/map/constants";
import { MAP_STYLE_DARK } from "@/lib/config";

/** OpenFreeMap dark — harmonizes with abyss / navy chrome. */
export const NAUTICAL_DARK_STYLE_URL = MAP_STYLE_DARK;

/** Carto Dark Matter raster fallback when vector style is unreachable. */
export const CARTO_DARK_MATTER_RASTER: StyleSpecification = {
  version: 8,
  name: "fmt-carto-dark-fallback",
  sources: {
    "carto-dark": {
      type: "raster",
      tiles: [
        "https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
        "https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
        "https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
      ],
      tileSize: 256,
      attribution: "&copy; OpenStreetMap &copy; CARTO",
    },
  },
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": C2_ABYSS },
    },
    {
      id: "carto-dark-raster",
      type: "raster",
      source: "carto-dark",
      paint: {
        "raster-opacity": 0.92,
        "raster-brightness-min": 0.05,
        "raster-brightness-max": 0.75,
        "raster-saturation": -0.35,
      },
    },
  ],
};

/** Headless / offline-safe empty style — map never crashes without tiles. */
export const ABYSS_FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  name: "fmt-abyss-fallback",
  sources: {},
  layers: [
    {
      id: "background",
      type: "background",
      paint: {
        "background-color": C2_ABYSS,
      },
    },
    {
      id: "fmt-fallback-vignette",
      type: "background",
      paint: {
        "background-color": C2_NAVY,
        "background-opacity": 0.12,
      },
    },
  ],
};

export type MapStylePreference = "network" | "carto-raster" | "abyss";

/**
 * Resolves the basemap to use. Prefer OpenFreeMap dark; use static fallbacks in
 * mock/headless contexts so Playwright never depends on live tile CDNs.
 */
export function resolveMapStyle(
  opts: { mock?: boolean; offline?: boolean } = {},
): string | StyleSpecification {
  if (opts.mock || opts.offline) {
    return ABYSS_FALLBACK_STYLE;
  }
  return NAUTICAL_DARK_STYLE_URL;
}

export function isStyleSpecification(
  style: string | StyleSpecification,
): style is StyleSpecification {
  return typeof style !== "string";
}