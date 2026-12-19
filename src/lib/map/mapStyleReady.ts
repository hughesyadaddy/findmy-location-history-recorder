import type { Map as MapLibreMap } from "maplibre-gl";

export type MapCamera = {
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
};

export function captureMapCamera(map: MapLibreMap): MapCamera {
  const center = map.getCenter();
  return {
    center: [center.lng, center.lat],
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
  };
}

export function restoreMapCamera(map: MapLibreMap, camera: MapCamera): void {
  map.jumpTo({
    center: camera.center,
    zoom: camera.zoom,
    bearing: camera.bearing,
    pitch: camera.pitch,
  });
}

/**
 * Run `fn` once the basemap style has finished loading (handles async `setStyle`).
 * Returns a cleanup that cancels pending listeners.
 */
export function whenStyleReady(
  map: MapLibreMap,
  fn: () => void,
): () => void {
  if (map.isStyleLoaded()) {
    fn();
    return () => {};
  }
  let settled = false;
  const run = () => {
    if (settled || !map.isStyleLoaded()) return;
    settled = true;
    map.off("styledata", run);
    map.off("style.load", run);
    map.off("idle", run);
    fn();
  };
  map.on("styledata", run);
  map.on("style.load", run);
  map.on("idle", run);
  return () => {
    settled = true;
    map.off("styledata", run);
    map.off("style.load", run);
    map.off("idle", run);
  };
}