/** C2 Nautical map accent colors (match `src/styles/tokens.css`). */
export const C2_ABYSS = "#06101F";
export const C2_NAVY = "#11264A";
export const C2_SEA_GLASS = "#2BD4C8";
export const C2_SKY = "#5B9BFF";
export const C2_AMBER = "#FFB938";

export const LAYER = {
  hotspotsGlow: "fmt-hotspots-glow",
  tripsLine: "fmt-trips-line",
  tripsSelectedGlow: "fmt-trips-selected-glow",
  gapsLine: "fmt-gaps-line",
  gapsSelectedGlow: "fmt-gaps-selected-glow",
  stopsBubble: "fmt-stops-bubble",
  stopsSelectedRing: "fmt-stops-selected-ring",
} as const;

export const SOURCE = {
  hotspots: "fmt-hotspots",
  trips: "fmt-trips",
  gaps: "fmt-gaps",
  stops: "fmt-stops",
} as const;

/** Layers that must never exist (no breadcrumb dots along routes). */
export const FORBIDDEN_ROUTE_DOT_LAYERS = [
  "fmt-trip-dots",
  "fmt-route-points",
  "fmt-track-dots",
  "fmt-breadcrumb",
] as const;