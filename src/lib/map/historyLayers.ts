import type { GeoJSON } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { LAYER, SOURCE, TRIP_ARROW_IMAGE } from "@/lib/map/constants";
import type { MapThemeColors } from "@/lib/map/mapColors";

export type HistoryGeo = {
  hotspots: GeoJSON.FeatureCollection;
  stops: GeoJSON.FeatureCollection;
  trips: GeoJSON.FeatureCollection;
  gaps: GeoJSON.FeatureCollection;
  breadcrumbs: GeoJSON.FeatureCollection;
};

function ensureTripArrowImage(map: MapLibreMap): void {
  if (map.hasImage(TRIP_ARROW_IMAGE)) return;
  const size = 24;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(size / 2, 4);
  ctx.lineTo(size - 6, size - 8);
  ctx.lineTo(size / 2, size - 12);
  ctx.lineTo(6, size - 8);
  ctx.closePath();
  ctx.fill();
  const imageData = ctx.getImageData(0, 0, size, size);
  map.addImage(TRIP_ARROW_IMAGE, imageData, { sdf: true });
}

function addHistoryLayers(map: MapLibreMap, colors: MapThemeColors): void {
  ensureTripArrowImage(map);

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
          0.45,
          14,
          0.9,
        ],
        "heatmap-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          8,
          12,
          12,
          28,
          15,
          42,
        ],
        "heatmap-opacity": 0.58,
        "heatmap-color": [
          "interpolate",
          ["linear"],
          ["heatmap-density"],
          0,
          "rgba(0,0,0,0)",
          0.15,
          "rgba(43,212,200,0.08)",
          0.35,
          "rgba(43,212,200,0.35)",
          0.55,
          "rgba(91,155,255,0.45)",
          0.72,
          "rgba(255,185,56,0.55)",
          0.9,
          "rgba(255,120,80,0.72)",
          1,
          "rgba(255,94,58,0.82)",
        ],
      },
    });
  }

  if (!map.getSource(SOURCE.trips)) {
    map.addSource(SOURCE.trips, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: LAYER.tripsLine,
      type: "line",
      source: SOURCE.trips,
      paint: {
        "line-color": colors.route,
        "line-width": ["case", ["==", ["get", "selected"], true], 4.5, 3],
        "line-opacity": 0.92,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: LAYER.tripsArrows,
      type: "symbol",
      source: SOURCE.trips,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 65,
        "icon-image": TRIP_ARROW_IMAGE,
        "icon-size": 0.32,
        "icon-allow-overlap": true,
        "icon-rotation-alignment": "map",
      },
      paint: {
        "icon-color": colors.route,
        "icon-opacity": 0.75,
      },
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
        "line-width": ["case", ["==", ["get", "selected"], true], 4.5, 3],
        "line-opacity": 0.9,
        "line-dasharray": [2, 3],
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: LAYER.gapsSelectedGlow,
      type: "line",
      source: SOURCE.gaps,
      filter: ["==", ["get", "selected"], true],
      paint: {
        "line-color": colors.amber,
        "line-width": 8,
        "line-opacity": 0.4,
        "line-blur": 1,
        "line-dasharray": [2, 3],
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
        "circle-radius": 3.5,
        "circle-color": colors.seaGlass,
        "circle-stroke-width": 1,
        "circle-stroke-color": colors.markerStroke,
        "circle-opacity": 0.92,
      },
    });
  }

  if (!map.getSource(SOURCE.stops)) {
    map.addSource(SOURCE.stops, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: LAYER.stopsBubble,
      type: "circle",
      source: SOURCE.stops,
      paint: {
        "circle-radius": ["get", "bubbleRadius"],
        "circle-color": colors.seaGlass,
        "circle-stroke-width": 1.5,
        "circle-stroke-color": colors.markerStroke,
        "circle-opacity": 0.95,
      },
    });
    map.addLayer({
      id: LAYER.stopsSelectedRing,
      type: "circle",
      source: SOURCE.stops,
      filter: ["==", ["get", "selected"], true],
      paint: {
        "circle-radius": ["+", ["get", "bubbleRadius"], 4],
        "circle-color": colors.amber,
        "circle-opacity": 0.3,
        "circle-blur": 0.4,
        "circle-stroke-width": 2,
        "circle-stroke-color": colors.amber,
      },
    });
  }
}

export function applyHistoryPaint(map: MapLibreMap, colors: MapThemeColors): void {
  if (map.getLayer(LAYER.tripsLine)) {
    map.setPaintProperty(LAYER.tripsLine, "line-color", colors.route);
  }
  if (map.getLayer(LAYER.tripsArrows)) {
    map.setPaintProperty(LAYER.tripsArrows, "icon-color", colors.route);
  }
  if (map.getLayer(LAYER.gapsLine)) {
    map.setPaintProperty(LAYER.gapsLine, "line-color", colors.gapLine);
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
}

export function syncHistoryGeoJson(
  map: MapLibreMap,
  data: HistoryGeo,
  colors: MapThemeColors,
): void {
  const run = () => {
    addHistoryLayers(map, colors);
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
  if (map.isStyleLoaded()) run();
  else map.once("styledata", run);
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