import type { Map as MapLibreMap } from "maplibre-gl";
import type { ResolvedMapTheme } from "@/lib/map/style";

/** Option C — muted paper (light) / deep slate (dark) basemap backgrounds. */
const BACKGROUND: Record<ResolvedMapTheme, string> = {
  light: "#EEF2F7",
  dark: "#1A2332",
};

export function applyBasemapTone(
  map: MapLibreMap,
  theme: ResolvedMapTheme,
): void {
  if (!map.getLayer("background")) return;
  try {
    map.setPaintProperty("background", "background-color", BACKGROUND[theme]);
  } catch {
    /* style layer may still be swapping */
  }
}