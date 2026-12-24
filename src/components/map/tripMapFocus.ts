import type {
  GapSegment,
  RecorderLocation,
  StopSegment,
  TripSegment,
} from "@/types/contracts";
import { buildTripRoute } from "@/lib/map/routeGeometry";
import type { TransitPackIndex } from "@/lib/track/transitPack";

type LonLat = [number, number];

/** Coordinates used to fit the map when a trip is selected: the drawn route. */
export function coordinatesForTripFocus(
  trip: TripSegment,
  locations: RecorderLocation[],
  stops: StopSegment[],
  gaps: GapSegment[],
  pack?: TransitPackIndex | null,
): LonLat[] {
  return buildTripRoute(trip, locations, stops, gaps, pack).coordinates;
}

/** Dynamic max zoom so short walks zoom in tighter. */
export function maxZoomForTripDistance(distanceM: number): number {
  if (distanceM < 400) return 16.5;
  if (distanceM < 2000) return 15.5;
  return 14.5;
}

export function boundsForTripFocus(
  trip: TripSegment,
  locations: RecorderLocation[],
  stops: StopSegment[],
  gaps: GapSegment[],
): [[number, number], [number, number]] | null {
  const coords = coordinatesForTripFocus(trip, locations, stops, gaps);
  if (!coords.length) return null;
  let west = coords[0]![0];
  let east = coords[0]![0];
  let south = coords[0]![1];
  let north = coords[0]![1];
  for (const [lon, lat] of coords) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  if (west === east && south === north) {
    const pad = 0.002;
    return [
      [west - pad, south - pad],
      [east + pad, north + pad],
    ];
  }
  return [
    [west, south],
    [east, north],
  ];
}