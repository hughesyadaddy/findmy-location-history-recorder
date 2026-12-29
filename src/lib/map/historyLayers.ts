import type { ExpressionSpecification } from "@maplibre/maplibre-gl-style-spec";
import type { GeoJSON } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { applyBasemapTone } from "@/lib/map/basemapTone";
import { LAYER, SOURCE, TRIP_ARROW_IMAGE } from "@/lib/map/constants";
import { MAP_LABEL_FONT_BOLD } from "@/lib/map/fonts";
import { MAP_PILL_MAX_WIDTH } from "@/lib/map/labels";
import type { MapThemeColors } from "@/lib/map/mapColors";
import { whenStyleReady } from "@/lib/map/mapStyleReady";
import type { ResolvedMapTheme } from "@/lib/map/style";
import {
  registerTripArrowImage,
  tripsArrowsIconOpacity,
  tripsArrowsIconSize,
  tripsArrowsLayerLayout,
} from "@/lib/map/tripArrow";

const LAYER_TRIPS_SELECTED_CASING = "fmt-trips-selected-casing";
const LAYER_TRIPS_RAIL_OUTLINE = "fmt-trips-rail-outline";

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

export type HistoryGeo = {
  hotspots: GeoJSON.FeatureCollection;
  stops: GeoJSON.FeatureCollection;
  trips: GeoJSON.FeatureCollection;
  legPills?: GeoJSON.FeatureCollection;
  gaps: GeoJSON.FeatureCollection;
  breadcrumbs: GeoJSON.FeatureCollection;
};

/** Slight screen-space separation so overlapping incoming & outgoing legs stay readable. */
const LEG_LINE_OFFSET: ExpressionSpecification = [
  "match",
  ["get", "legRole"],
  "incoming",
  -3.5,
  "outgoing",
  3.5,
  0,
];

function legGlowColor(colors: MapThemeColors): ExpressionSpecification {
  return [
    "match",
    ["get", "legRole"],
    "incoming",
    colors.incoming,
    "outgoing",
    colors.outgoing,
    colors.amber,
  ];
}

function stopRoleRingColor(colors: MapThemeColors): ExpressionSpecification {
  return [
    "match",
    ["get", "stopRole"],
    "selected",
    colors.amber,
    "origin",
    colors.incoming,
    "destination",
    colors.outgoing,
    colors.amber,
  ];
}

function stopBubbleColor(colors: MapThemeColors): ExpressionSpecification {
  return [
    "match",
    ["get", "stopRole"],
    "selected",
    colors.amber,
    "origin",
    colors.incoming,
    "destination",
    colors.outgoing,
    colors.seaGlass,
  ];
}

function legPillTextColor(colors: MapThemeColors): ExpressionSpecification {
  return [
    "match",
    ["get", "legRole"],
    "incoming",
    colors.incoming,
    "outgoing",
    colors.outgoing,
    colors.pillText,
  ];
}

function thermalHeatmapColor(): ExpressionSpecification {
  return [
    "interpolate",
    ["linear"],
    ["heatmap-density"],
    0,
    "rgba(0,0,0,0)",
    0.12,
    "rgba(251,191,36,0.12)",
    0.35,
    "rgba(251,146,60,0.28)",
    0.58,
    "rgba(249,115,22,0.42)",
    0.78,
    "rgba(244,63,94,0.55)",
    1,
    "rgba(225,29,72,0.68)",
  ];
}

function addHistoryLayers(
  map: MapLibreMap,
  colors: MapThemeColors,
  theme: ResolvedMapTheme,
): void {
  registerTripArrowImage(map, theme);

  if (!map.getSource(SOURCE.hotspots)) {
    map.addSource(SOURCE.hotspots, { type: "geojson", data: EMPTY_FC });
    map.addLayer({
      id: LAYER.hotspotsHeatmap,
      type: "heatmap",
      source: SOURCE.hotspots,
      paint: {
        "heatmap-weight": ["get", "heatWeight"],
        "heatmap-intensity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          colors.thermalIntensity * 0.65,
          14,
          colors.thermalIntensity,
        ],
        "heatmap-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          14,
          13,
          28,
          16,
          44,
        ],
        "heatmap-opacity": 0.7,
        "heatmap-color": thermalHeatmapColor(),
      },
    });
  }

  if (!map.getSource(SOURCE.stops)) {
    map.addSource(SOURCE.stops, { type: "geojson", data: EMPTY_FC });
    map.addLayer({
      id: LAYER.stopsDwellHeatmap,
      type: "heatmap",
      source: SOURCE.stops,
      paint: {
        "heatmap-weight": ["get", "dwellHeat"],
        "heatmap-intensity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          colors.thermalIntensity * 0.55,
          15,
          colors.thermalIntensity * 0.95,
        ],
        "heatmap-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          11,
          14,
          14,
          26,
          16,
          36,
        ],
        "heatmap-opacity": 0.48,
        "heatmap-color": thermalHeatmapColor(),
      },
    });
  }

  if (!map.getSource(SOURCE.trips)) {
    map.addSource(SOURCE.trips, { type: "geojson", data: EMPTY_FC });
    map.addLayer({
      id: LAYER.tripsSelectedGlow,
      type: "line",
      source: SOURCE.trips,
      filter: ["==", ["get", "legRole"], "selected"],
      paint: {
        "line-color": legGlowColor(colors),
        "line-width": 11,
        "line-opacity": 0.3,
        "line-blur": 2.2,
        "line-offset": LEG_LINE_OFFSET,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: LAYER_TRIPS_SELECTED_CASING,
      type: "line",
      source: SOURCE.trips,
      filter: ["==", ["get", "legRole"], "selected"],
      paint: {
        "line-color": theme === "dark" ? "#0F172A" : "#FFFFFF",
        "line-width": 7.8,
        "line-opacity": 0.92,
        "line-offset": LEG_LINE_OFFSET,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: LAYER_TRIPS_RAIL_OUTLINE,
      type: "line",
      source: SOURCE.trips,
      filter: ["==", ["get", "railColor"], true],
      paint: {
        "line-color": theme === "dark" ? "#F8FAFC" : "#1E293B",
        "line-width": ["+", ["coalesce", ["get", "lineWidth"], 3], 2.2],
        "line-opacity": ["*", ["coalesce", ["get", "lineOpacity"], 0.9], 0.75],
        "line-offset": LEG_LINE_OFFSET,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: LAYER.tripsLine,
      type: "line",
      source: SOURCE.trips,
      paint: {
        "line-color": ["coalesce", ["get", "lineColor"], colors.route],
        "line-width": ["coalesce", ["get", "lineWidth"], 3],
        "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.9],
        "line-offset": LEG_LINE_OFFSET,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: LAYER.tripsArrows,
      type: "symbol",
      source: SOURCE.trips,
      layout: {
        ...tripsArrowsLayerLayout,
        "icon-image": TRIP_ARROW_IMAGE,
        "icon-size": tripsArrowsIconSize,
      },
      paint: {
        "icon-opacity": tripsArrowsIconOpacity,
      },
    });
  }

  if (!map.getSource(SOURCE.gaps)) {
    map.addSource(SOURCE.gaps, { type: "geojson", data: EMPTY_FC });
    map.addLayer({
      id: LAYER.gapsLine,
      type: "line",
      source: SOURCE.gaps,
      paint: {
        "line-color": colors.gapLine,
        "line-width": ["case", ["==", ["get", "selected"], true], 4, 2.5],
        "line-opacity": 0.78,
        "line-dasharray": [1.5, 2.5],
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: LAYER.gapsLabels,
      type: "symbol",
      source: SOURCE.gaps,
      layout: {
        "symbol-placement": "line-center",
        "text-field": ["get", "gapLabel"],
        "text-max-width": MAP_PILL_MAX_WIDTH,
        "text-size": 11,
        "text-font": [...MAP_LABEL_FONT_BOLD],
        "text-allow-overlap": false,
        "text-ignore-placement": false,
        "text-padding": 4,
      },
      paint: {
        "text-color": colors.pillText,
        "text-halo-color": colors.pillHalo,
        "text-halo-width": 2,
        "text-halo-blur": 0.5,
      },
    });
    map.addLayer({
      id: LAYER.gapsSelectedGlow,
      type: "line",
      source: SOURCE.gaps,
      filter: ["==", ["get", "selected"], true],
      paint: {
        "line-color": colors.amber,
        "line-width": 7,
        "line-opacity": 0.38,
        "line-blur": 1,
        "line-dasharray": [1.5, 2.5],
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
  }

  if (!map.getSource(SOURCE.breadcrumbs)) {
    map.addSource(SOURCE.breadcrumbs, { type: "geojson", data: EMPTY_FC });
    map.addLayer({
      id: LAYER.breadcrumbs,
      type: "circle",
      source: SOURCE.breadcrumbs,
      paint: {
        "circle-radius": 3.5,
        "circle-color": colors.seaGlass,
        "circle-opacity": 0.78,
        "circle-stroke-width": 1.2,
        "circle-stroke-color": colors.markerStroke,
      },
    });
  }

  if (!map.getLayer(LAYER.stopsBubble)) {
    map.addLayer({
      id: LAYER.stopsSelectedRing,
      type: "circle",
      source: SOURCE.stops,
      filter: [
        "any",
        ["==", ["get", "selected"], true],
        ["==", ["get", "hovered"], true],
        ["==", ["get", "related"], true],
      ],
      paint: {
        "circle-radius": ["+", ["get", "bubbleRadius"], 7],
        "circle-color": stopRoleRingColor(colors),
        "circle-opacity": 0.28,
        "circle-blur": 0.35,
        "circle-stroke-width": 2.2,
        "circle-stroke-color": stopRoleRingColor(colors),
      },
    });
    map.addLayer({
      id: LAYER.stopsBubble,
      type: "circle",
      source: SOURCE.stops,
      paint: {
        "circle-radius": ["get", "bubbleRadius"],
        "circle-color": stopBubbleColor(colors),
        "circle-stroke-width": 2.4,
        "circle-stroke-color": colors.markerStroke,
        "circle-opacity": ["case", ["==", ["get", "dimmed"], true], 0.3, 0.98],
        "circle-stroke-opacity": [
          "case",
          ["==", ["get", "dimmed"], true],
          0.35,
          1,
        ],
      },
    });
    map.addLayer({
      id: LAYER.stopsLabels,
      type: "symbol",
      source: SOURCE.stops,
      layout: {
        "text-field": ["get", "pillLabel"],
        "text-max-width": MAP_PILL_MAX_WIDTH,
        "text-size": 11.5,
        "text-font": [...MAP_LABEL_FONT_BOLD],
        "text-variable-anchor": ["top", "bottom", "left", "right"],
        "text-radial-offset": 1.45,
        "text-justify": "center",
        "text-line-height": 1.25,
        "text-allow-overlap": false,
        "text-optional": true,
        "text-padding": 4,
        "symbol-sort-key": ["-", ["get", "labelPriority"]],
      },
      paint: {
        "text-color": colors.pillText,
        "text-halo-color": colors.pillHalo,
        "text-halo-width": 2.4,
        "text-halo-blur": 0.4,
        "text-opacity": ["case", ["==", ["get", "dimmed"], true], 0.3, 1],
      },
    });
  }

  if (!map.getSource(SOURCE.legPills)) {
    map.addSource(SOURCE.legPills, { type: "geojson", data: EMPTY_FC });
    map.addLayer({
      id: LAYER.tripsLegPills,
      type: "symbol",
      source: SOURCE.legPills,
      layout: {
        "text-field": ["get", "label"],
        "text-max-width": MAP_PILL_MAX_WIDTH,
        "text-size": 11,
        "text-font": [...MAP_LABEL_FONT_BOLD],
        "text-offset": [
          "match",
          ["get", "legRole"],
          "incoming",
          ["literal", [0, 0.9]],
          "outgoing",
          ["literal", [0, -0.9]],
          ["literal", [0, 0]],
        ],
        "text-allow-overlap": false,
        "text-ignore-placement": false,
        "text-padding": 8,
      },
      paint: {
        "text-color": legPillTextColor(colors),
        "text-halo-color": colors.pillHalo,
        "text-halo-width": 3.2,
        "text-halo-blur": 0.3,
      },
    });
  }
}

export function applyHistoryPaint(
  map: MapLibreMap,
  colors: MapThemeColors,
  theme: ResolvedMapTheme = "light",
): void {
  if (map.getLayer(LAYER.hotspotsHeatmap)) {
    map.setPaintProperty(LAYER.hotspotsHeatmap, "heatmap-intensity", [
      "interpolate",
      ["linear"],
      ["zoom"],
      9,
      colors.thermalIntensity * 0.65,
      14,
      colors.thermalIntensity,
    ]);
  }
  if (map.getLayer(LAYER.stopsDwellHeatmap)) {
    map.setPaintProperty(LAYER.stopsDwellHeatmap, "heatmap-intensity", [
      "interpolate",
      ["linear"],
      ["zoom"],
      10,
      colors.thermalIntensity * 0.55,
      15,
      colors.thermalIntensity * 0.95,
    ]);
  }
  if (map.getLayer(LAYER.tripsSelectedGlow)) {
    map.setPaintProperty(
      LAYER.tripsSelectedGlow,
      "line-color",
      legGlowColor(colors),
    );
  }
  if (map.getLayer(LAYER_TRIPS_SELECTED_CASING)) {
    map.setPaintProperty(
      LAYER_TRIPS_SELECTED_CASING,
      "line-color",
      theme === "dark" ? "#0F172A" : "#FFFFFF",
    );
  }
  if (map.getLayer(LAYER_TRIPS_RAIL_OUTLINE)) {
    map.setPaintProperty(
      LAYER_TRIPS_RAIL_OUTLINE,
      "line-color",
      theme === "dark" ? "#F8FAFC" : "#1E293B",
    );
  }
  if (map.getLayer(LAYER.tripsLine)) {
    map.setPaintProperty(LAYER.tripsLine, "line-color", [
      "coalesce",
      ["get", "lineColor"],
      colors.route,
    ]);
  }
  if (map.getLayer(LAYER.tripsLegPills)) {
    map.setPaintProperty(
      LAYER.tripsLegPills,
      "text-color",
      legPillTextColor(colors),
    );
    map.setPaintProperty(
      LAYER.tripsLegPills,
      "text-halo-color",
      colors.pillHalo,
    );
  }
  if (map.getLayer(LAYER.gapsLine)) {
    map.setPaintProperty(LAYER.gapsLine, "line-color", colors.gapLine);
  }
  if (map.getLayer(LAYER.gapsLabels)) {
    map.setPaintProperty(LAYER.gapsLabels, "text-color", colors.pillText);
    map.setPaintProperty(LAYER.gapsLabels, "text-halo-color", colors.pillHalo);
  }
  if (map.getLayer(LAYER.breadcrumbs)) {
    map.setPaintProperty(LAYER.breadcrumbs, "circle-color", colors.seaGlass);
    map.setPaintProperty(
      LAYER.breadcrumbs,
      "circle-stroke-color",
      colors.markerStroke,
    );
  }
  if (map.getLayer(LAYER.stopsBubble)) {
    map.setPaintProperty(
      LAYER.stopsBubble,
      "circle-color",
      stopBubbleColor(colors),
    );
    map.setPaintProperty(
      LAYER.stopsBubble,
      "circle-stroke-color",
      colors.markerStroke,
    );
  }
  if (map.getLayer(LAYER.stopsSelectedRing)) {
    map.setPaintProperty(
      LAYER.stopsSelectedRing,
      "circle-color",
      stopRoleRingColor(colors),
    );
    map.setPaintProperty(
      LAYER.stopsSelectedRing,
      "circle-stroke-color",
      stopRoleRingColor(colors),
    );
  }
  if (map.getLayer(LAYER.stopsLabels)) {
    map.setPaintProperty(LAYER.stopsLabels, "text-color", colors.pillText);
    map.setPaintProperty(LAYER.stopsLabels, "text-halo-color", colors.pillHalo);
  }
}

export function syncHistoryGeoJson(
  map: MapLibreMap,
  data: HistoryGeo,
  colors: MapThemeColors,
  theme: ResolvedMapTheme,
): () => void {
  const run = () => {
    applyBasemapTone(map, theme);
    addHistoryLayers(map, colors, theme);
    applyHistoryPaint(map, colors, theme);
    const h = map.getSource(SOURCE.hotspots) as GeoJSONSource | undefined;
    const t = map.getSource(SOURCE.trips) as GeoJSONSource | undefined;
    const lp = map.getSource(SOURCE.legPills) as GeoJSONSource | undefined;
    const s = map.getSource(SOURCE.stops) as GeoJSONSource | undefined;
    const g = map.getSource(SOURCE.gaps) as GeoJSONSource | undefined;
    const b = map.getSource(SOURCE.breadcrumbs) as GeoJSONSource | undefined;
    h?.setData(data.hotspots);
    t?.setData(data.trips);
    lp?.setData(data.legPills ?? EMPTY_FC);
    s?.setData(data.stops);
    g?.setData(data.gaps);
    b?.setData(data.breadcrumbs);
  };
  return whenStyleReady(map, run);
}

export function clearHistoryGeoJson(map: MapLibreMap): void {
  for (const id of [
    SOURCE.stops,
    SOURCE.trips,
    SOURCE.legPills,
    SOURCE.gaps,
    SOURCE.hotspots,
    SOURCE.breadcrumbs,
  ]) {
    const src = map.getSource(id) as GeoJSONSource | undefined;
    src?.setData(EMPTY_FC);
  }
}
