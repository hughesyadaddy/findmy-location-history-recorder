/** C2 Nautical map accent colors (match `src/styles/tokens.css`). */
export const C2_ABYSS = "#06101F";
export const C2_NAVY = "#11264A";
export const C2_SEA_GLASS = "#2BD4C8";
export const C2_SKY = "#38BDF8";
export const C2_AMBER = "#FFB938";
export const C2_INCOMING_DARK = "#2DD4BF";
export const C2_INCOMING_LIGHT = "#0D9488";
export const C2_OUTGOING_DARK = "#FB923C";
export const C2_OUTGOING_LIGHT = "#EA580C";

export const LAYER = {
  hotspotsHeatmap: "fmt-hotspots-heatmap",
  stopsDwellHeatmap: "fmt-stops-dwell-heatmap",
  tripsLine: "fmt-trips-line",
  tripsArrows: "fmt-trips-arrows",
  tripsSelectedGlow: "fmt-trips-selected-glow",
  tripsLegPills: "fmt-trips-leg-pills",
  gapsLine: "fmt-gaps-line",
  gapsLabels: "fmt-gaps-labels",
  gapsSelectedGlow: "fmt-gaps-selected-glow",
  breadcrumbs: "fmt-breadcrumbs",
  stopsBubble: "fmt-stops-bubble",
  stopsLabels: "fmt-stops-labels",
  stopsSelectedRing: "fmt-stops-selected-ring",
} as const;

export const SOURCE = {
  hotspots: "fmt-hotspots",
  trips: "fmt-trips",
  legPills: "fmt-leg-pills",
  gaps: "fmt-gaps",
  breadcrumbs: "fmt-breadcrumbs",
  stops: "fmt-stops",
} as const;

export const TRIP_ARROW_IMAGE = "fmt-trip-arrow";
