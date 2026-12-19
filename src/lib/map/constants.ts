/** C2 Nautical map accent colors (match `src/styles/tokens.css`). */
export const C2_ABYSS = "#06101F";
export const C2_NAVY = "#11264A";
export const C2_SEA_GLASS = "#2BD4C8";
export const C2_SKY = "#5B9BFF";
export const C2_AMBER = "#FFB938";

export const LAYER = {
  hotspotsHeatmap: "fmt-hotspots-heatmap",
  tripsLine: "fmt-trips-line",
  tripsArrows: "fmt-trips-arrows",
  tripsSelectedGlow: "fmt-trips-selected-glow",
  gapsLine: "fmt-gaps-line",
  gapsSelectedGlow: "fmt-gaps-selected-glow",
  breadcrumbs: "fmt-breadcrumbs",
  stopsBubble: "fmt-stops-bubble",
  stopsSelectedRing: "fmt-stops-selected-ring",
} as const;

export const SOURCE = {
  hotspots: "fmt-hotspots",
  trips: "fmt-trips",
  gaps: "fmt-gaps",
  breadcrumbs: "fmt-breadcrumbs",
  stops: "fmt-stops",
} as const;

export const TRIP_ARROW_IMAGE = "fmt-trip-arrow";