import type { GeoJSON } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { LAYER, SOURCE } from "@/lib/map/constants";
import type { MapThemeColors } from "@/lib/map/mapColors";

export type HistoryGeo = {
  hotspots: GeoJSON.FeatureCollection;
  stops: GeoJSON.FeatureCollection;
  trips: GeoJSON.FeatureCollection;
  gaps: GeoJSON.FeatureCollection;
};

function addHistoryLayers(map: MapLibreMap, colors: MapThemeColors): void {
  if (!map.getSource(SOURCE.hotspots)) {
    map.addSource(SOURCE.hotspots, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: LAYER.hotspotsGlow,
      type: "circle",
      source: SOURCE.hotspots,
      paint: {
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["get", "heatIntensity"],
          0.15,
          18,
          1,
          52,
        ],
        "circle-color": colors.seaGlass,
        "circle-opacity": [
          "interpolate",
          ["linear"],
          ["get", "heatIntensity"],
          0.15,
          0.12,
          1,
          0.38,
        ],
        "circle-blur": 0.85,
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
        "line-width": ["case", ["==", ["get", "selected"], true], 5.5, 3.5],
        "line-opacity": 0.92,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: LAYER.tripsSelectedGlow,
      type: "line",
      source: SOURCE.trips,
      filter: ["==", ["get", "selected"], true],
      paint: {
        "line-color": colors.amber,
        "line-width": 9,
        "line-opacity": 0.45,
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
        "circle-stroke-width": 2,
        "circle-stroke-color": colors.markerStroke,
        "circle-opacity": 0.92,
      },
    });
    map.addLayer({
      id: LAYER.stopsSelectedRing,
      type: "circle",
      source: SOURCE.stops,
      filter: ["==", ["get", "selected"], true],
      paint: {
        "circle-radius": ["+", ["get", "bubbleRadius"], 8],
        "circle-color": colors.amber,
        "circle-opacity": 0.35,
        "circle-blur": 0.5,
        "circle-stroke-width": 3,
        "circle-stroke-color": colors.amber,
      },
    });
  }
}

export function applyHistoryPaint(map: MapLibreMap, colors: MapThemeColors): void {
  if (map.getLayer(LAYER.hotspotsGlow)) {
    map.setPaintProperty(LAYER.hotspotsGlow, "circle-color", colors.seaGlass);
  }
  if (map.getLayer(LAYER.tripsLine)) {
    map.setPaintProperty(LAYER.tripsLine, "line-color", colors.route);
  }
  if (map.getLayer(LAYER.gapsLine)) {
    map.setPaintProperty(LAYER.gapsLine, "line-color", colors.gapLine);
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
    h?.setData(data.hotspots);
    t?.setData(data.trips);
    s?.setData(data.stops);
    g?.setData(data.gaps);
  };
  if (map.isStyleLoaded()) run();
  else map.once("styledata", run);
}

export function clearHistoryGeoJson(map: MapLibreMap): void {
  for (const id of [SOURCE.stops, SOURCE.trips, SOURCE.gaps, SOURCE.hotspots]) {
    const src = map.getSource(id) as GeoJSONSource | undefined;
    src?.setData({ type: "FeatureCollection", features: [] });
  }
}