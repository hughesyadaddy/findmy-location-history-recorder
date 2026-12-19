import type { ExpressionSpecification } from "@maplibre/maplibre-gl-style-spec";
import type { GeoJSON } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { applyBasemapTone } from "@/lib/map/basemapTone";
import { LAYER, SOURCE, TRIP_ARROW_IMAGE } from "@/lib/map/constants";
import { MAP_LABEL_FONT, MAP_LABEL_FONT_BOLD } from "@/lib/map/fonts";
import type { MapThemeColors } from "@/lib/map/mapColors";
import { whenStyleReady } from "@/lib/map/mapStyleReady";
import type { ResolvedMapTheme } from "@/lib/map/style";

export type HistoryGeo = {
  hotspots: GeoJSON.FeatureCollection;
  stops: GeoJSON.FeatureCollection;
  trips: GeoJSON.FeatureCollection;
  gaps: GeoJSON.FeatureCollection;
  breadcrumbs: GeoJSON.FeatureCollection;
};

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

function drawChevron(
  ctx: CanvasRenderingContext2D,
  size: number,
  fill: string,
  stroke: string,
): void {
  const cx = size / 2;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, 3);
  ctx.lineTo(size - 4, size - 8);
  ctx.lineTo(cx, size - 12);
  ctx.lineTo(4, size - 8);
  ctx.closePath();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.fill();
}

function ensureTripArrowImage(map: MapLibreMap, theme: ResolvedMapTheme): void {
  if (map.hasImage(TRIP_ARROW_IMAGE)) {
    map.removeImage(TRIP_ARROW_IMAGE);
  }
  const size = 28;
  const pixelRatio = 2;
  const canvas = document.createElement("canvas");
  canvas.width = size * pixelRatio;
  canvas.height = size * pixelRatio;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(pixelRatio, pixelRatio);
  ctx.clearRect(0, 0, size, size);
  if (theme === "light") {
    drawChevron(ctx, size, "#FFFFFF", "#0F766E");
  } else {
    drawChevron(ctx, size, "#E0F2FE", "#0F172A");
  }
  const imageData = ctx.getImageData(0, 0, size * pixelRatio, size * pixelRatio);
  map.addImage(TRIP_ARROW_IMAGE, imageData, { pixelRatio });
}

function addHistoryLayers(
  map: MapLibreMap,
  colors: MapThemeColors,
  theme: ResolvedMapTheme,
): void {
  ensureTripArrowImage(map, theme);

  if (!map.getSource(SOURCE.hotspots)) {
    map.addSource(SOURCE.hotspots, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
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
          8,
          10,
          12,
          22,
          15,
          34,
        ],
        "heatmap-opacity": 0.5,
        "heatmap-color": thermalHeatmapColor(),
      },
    });
  }

  if (!map.getSource(SOURCE.stops)) {
    map.addSource(SOURCE.stops, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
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
        "heatmap-opacity": 0.62,
        "heatmap-color": thermalHeatmapColor(),
      },
    });
  }

  if (!map.getSource(SOURCE.trips)) {
    map.addSource(SOURCE.trips, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: LAYER.tripsSelectedGlow,
      type: "line",
      source: SOURCE.trips,
      filter: ["==", ["get", "selected"], true],
      paint: {
        "line-color": colors.amber,
        "line-width": 7,
        "line-opacity": 0.42,
        "line-blur": 1.2,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: LAYER.tripsLine,
      type: "line",
      source: SOURCE.trips,
      paint: {
        "line-color": colors.route,
        "line-width": ["coalesce", ["get", "lineWidth"], 3],
        "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.9],
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: LAYER.tripsArrows,
      type: "symbol",
      source: SOURCE.trips,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 70,
        "icon-image": TRIP_ARROW_IMAGE,
        "icon-size": [
          "interpolate",
          ["linear"],
          ["get", "lineOpacity"],
          0.22,
          0.55,
          0.38,
          0.62,
          0.92,
          0.82,
          0.95,
          0.88,
        ],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-rotation-alignment": "map",
      },
      paint: {
        "icon-opacity": [
          "interpolate",
          ["linear"],
          ["get", "lineOpacity"],
          0.22,
          0.5,
          0.38,
          0.58,
          0.92,
          0.9,
          0.95,
          0.95,
        ],
      },
    });
  }

  if (!map.getSource(SOURCE.gaps)) {
    map.addSource(SOURCE.gaps, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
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
    map.addSource(SOURCE.breadcrumbs, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: LAYER.breadcrumbs,
      type: "circle",
      source: SOURCE.breadcrumbs,
      paint: {
        "circle-radius": 3,
        "circle-color": colors.seaGlass,
        "circle-stroke-width": 1,
        "circle-stroke-color": colors.markerStroke,
        "circle-opacity": 0.82,
      },
    });
  }

  if (!map.getLayer(LAYER.stopsBubble)) {
    map.addLayer({
      id: LAYER.stopsBubble,
      type: "circle",
      source: SOURCE.stops,
      paint: {
        "circle-radius": ["+", ["get", "bubbleRadius"], 2],
        "circle-color": colors.seaGlass,
        "circle-stroke-width": 2,
        "circle-stroke-color": colors.markerStroke,
        "circle-opacity": 0.94,
      },
    });
    map.addLayer({
      id: LAYER.stopsSelectedRing,
      type: "circle",
      source: SOURCE.stops,
      filter: [
        "any",
        ["==", ["get", "selected"], true],
        ["==", ["get", "hovered"], true],
      ],
      paint: {
        "circle-radius": ["+", ["get", "bubbleRadius"], 6],
        "circle-color": colors.amber,
        "circle-opacity": 0.28,
        "circle-blur": 0.4,
        "circle-stroke-width": 2,
        "circle-stroke-color": colors.amber,
      },
    });
    map.addLayer({
      id: LAYER.stopsLabels,
      type: "symbol",
      source: SOURCE.stops,
      layout: {
        "text-field": ["get", "pillLabel"],
        "text-size": 11,
        "text-font": [...MAP_LABEL_FONT],
        "text-anchor": "top",
        "text-offset": [0, 1.1],
        "text-allow-overlap": false,
        "text-optional": true,
        "symbol-sort-key": ["-", ["get", "labelPriority"]],
      },
      paint: {
        "text-color": colors.pillText,
        "text-halo-color": colors.pillHalo,
        "text-halo-width": 2,
        "text-halo-blur": 0.5,
      },
    });
  }
}

export function applyHistoryPaint(map: MapLibreMap, colors: MapThemeColors): void {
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
  if (map.getLayer(LAYER.tripsLine)) {
    map.setPaintProperty(LAYER.tripsLine, "line-color", colors.route);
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
    map.setPaintProperty(LAYER.stopsBubble, "circle-color", colors.seaGlass);
    map.setPaintProperty(
      LAYER.stopsBubble,
      "circle-stroke-color",
      colors.markerStroke,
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
): void {
  const run = () => {
    applyBasemapTone(map, theme);
    addHistoryLayers(map, colors, theme);
    applyHistoryPaint(map, colors);
    const h = map.getSource(SOURCE.hotspots) as GeoJSONSource | undefined;
    const t = map.getSource(SOURCE.trips) as GeoJSONSource | undefined;
    const s = map.getSource(SOURCE.stops) as GeoJSONSource | undefined;
    const g = map.getSource(SOURCE.gaps) as GeoJSONSource | undefined;
    const b = map.getSource(SOURCE.breadcrumbs) as GeoJSONSource | undefined;
    h?.setData(data.hotspots);
    t?.setData(data.trips);
    s?.setData(data.stops);
    g?.setData(data.gaps);
    b?.setData(data.breadcrumbs);
  };
  whenStyleReady(map, run);
}

export function clearHistoryGeoJson(map: MapLibreMap): void {
  const empty: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: [],
  };
  for (const id of [
    SOURCE.stops,
    SOURCE.trips,
    SOURCE.gaps,
    SOURCE.hotspots,
    SOURCE.breadcrumbs,
  ]) {
    const src = map.getSource(id) as GeoJSONSource | undefined;
    src?.setData(empty);
  }
}