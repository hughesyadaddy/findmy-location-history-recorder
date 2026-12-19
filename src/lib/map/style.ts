import type { StyleSpecification } from "maplibre-gl";

export type ResolvedMapTheme = "light" | "dark";

/** OpenFreeMap — no API key; vector basemaps. */
export const OPENFREEMAP_LIBERTY_STYLE =
  "https://tiles.openfreemap.org/styles/liberty";
export const OPENFREEMAP_FIORD_STYLE =
  "https://tiles.openfreemap.org/styles/fiord";

export function resolveBasemapStyle(
  theme: ResolvedMapTheme,
): string | StyleSpecification {
  return theme === "light"
    ? OPENFREEMAP_LIBERTY_STYLE
    : OPENFREEMAP_FIORD_STYLE;
}

export function resolveMapStyle(opts: {
  theme?: ResolvedMapTheme;
  mock?: boolean;
  offline?: boolean;
} = {}): string | StyleSpecification {
  void opts.mock;
  void opts.offline;
  return resolveBasemapStyle(opts.theme ?? "dark");
}

export function isStyleSpecification(
  style: string | StyleSpecification,
): style is StyleSpecification {
  return typeof style !== "string";
}