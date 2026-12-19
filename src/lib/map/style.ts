import type { StyleSpecification } from "maplibre-gl";

const CARTO_SUBDOMAINS = ["a", "b", "c", "d"] as const;

function cartoTiles(path: string): string[] {
  return CARTO_SUBDOMAINS.map(
    (s) => `https://${s}.basemaps.cartocdn.com/rastertiles/${path}/{z}/{x}/{y}@2x.png`,
  );
}

export type ResolvedMapTheme = "light" | "dark";

/** CARTO Voyager — light street map. */
export function buildCartoVoyagerStyle(): StyleSpecification {
  return {
    version: 8,
    name: "fmt-carto-voyager",
    sources: {
      "carto-voyager": {
        type: "raster",
        tiles: cartoTiles("voyager"),
        tileSize: 256,
        attribution: "&copy; OpenStreetMap &copy; CARTO",
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: { "background-color": "#F5F8FC" },
      },
      {
        id: "carto-voyager-raster",
        type: "raster",
        source: "carto-voyager",
        paint: { "raster-opacity": 1 },
      },
    ],
  };
}

/** CARTO Dark Matter — dark street map. */
export function buildCartoDarkStyle(): StyleSpecification {
  return {
    version: 8,
    name: "fmt-carto-dark",
    sources: {
      "carto-dark": {
        type: "raster",
        tiles: cartoTiles("dark_all"),
        tileSize: 256,
        attribution: "&copy; OpenStreetMap &copy; CARTO",
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: { "background-color": "#06101F" },
      },
      {
        id: "carto-dark-raster",
        type: "raster",
        source: "carto-dark",
        paint: { "raster-opacity": 1 },
      },
    ],
  };
}

export function resolveBasemapStyle(theme: ResolvedMapTheme): StyleSpecification {
  return theme === "light" ? buildCartoVoyagerStyle() : buildCartoDarkStyle();
}

/** @deprecated mock/offline always use real CARTO raster tiles */
export function resolveMapStyle(opts: {
  theme?: ResolvedMapTheme;
  mock?: boolean;
  offline?: boolean;
} = {}): StyleSpecification {
  void opts.mock;
  void opts.offline;
  return resolveBasemapStyle(opts.theme ?? "dark");
}

export function isStyleSpecification(
  style: string | StyleSpecification,
): style is StyleSpecification {
  return typeof style !== "string";
}