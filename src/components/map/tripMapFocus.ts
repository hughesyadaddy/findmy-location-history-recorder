import type {
  GapSegment,
  RecorderLocation,
  StopSegment,
  TripSegment,
} from "@/types/contracts";
import {
  coordinatesNearlyCollinear,
  smoothLineCoordinates,
} from "@/lib/map/smooth";

type LonLat = [number, number];

function gapFallsBetween(
  gaps: GapSegment[],
  fromTst: number,
  toTst: number,
): boolean {
  return gaps.some((g) => g.startTst >= fromTst && g.endTst <= toTst);
}

function precedingStop(
  sortedStops: StopSegment[],
  tripStartTst: number,
): StopSegment | undefined {
  let best: StopSegment | undefined;
  for (const stop of sortedStops) {
    if (stop.leaveTst <= tripStartTst) {
      if (!best || stop.leaveTst > best.leaveTst) best = stop;
    }
  }
  return best;
}

function followingStop(
  sortedStops: StopSegment[],
  tripEndTst: number,
): StopSegment | undefined {
  let best: StopSegment | undefined;
  for (const stop of sortedStops) {
    if (stop.arriveTst >= tripEndTst) {
      if (!best || stop.arriveTst < best.arriveTst) best = stop;
    }
  }
  return best;
}

/** Lon/lat points used to fit the map when a trip is selected on the timeline. */
export function coordinatesForTripFocus(
  trip: TripSegment,
  locations: RecorderLocation[],
  stops: StopSegment[],
  gaps: GapSegment[],
): LonLat[] {
  const onTrip = locations
    .filter((l) => l.tst >= trip.startTst && l.tst <= trip.endTst)
    .sort((a, b) => a.tst - b.tst)
    .map((p) => [p.lon, p.lat] as LonLat);

  const sortedStops = [...stops].sort((a, b) => a.arriveTst - b.arriveTst);
  const coords: LonLat[] = [...onTrip];

  const departure = precedingStop(sortedStops, trip.startTst);
  if (
    departure &&
    !gapFallsBetween(gaps, departure.leaveTst, trip.startTst)
  ) {
    const anchor: LonLat = [departure.lon, departure.lat];
    if (!coords.length || coords[0]![0] !== anchor[0] || coords[0]![1] !== anchor[1]) {
      coords.unshift(anchor);
    }
  }

  const arrival = followingStop(sortedStops, trip.endTst);
  if (
    arrival &&
    !gapFallsBetween(gaps, trip.endTst, arrival.arriveTst)
  ) {
    const anchor: LonLat = [arrival.lon, arrival.lat];
    const last = coords[coords.length - 1];
    if (!last || last[0] !== anchor[0] || last[1] !== anchor[1]) {
      coords.push(anchor);
    }
  }

  return coords;
}

/** Includes smoothed arc vertices so curved two-point trips stay in frame. */
export function smoothedCoordinatesForTripFocus(
  trip: TripSegment,
  locations: RecorderLocation[],
  stops: StopSegment[],
  gaps: GapSegment[],
): LonLat[] {
  const anchored = coordinatesForTripFocus(trip, locations, stops, gaps);
  if (anchored.length < 2) return anchored;
  const sparseArc =
    anchored.length === 2 || coordinatesNearlyCollinear(anchored);
  return smoothLineCoordinates(anchored, 8, {
    fanIndex: sparseArc ? 0 : 0,
  });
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
  const coords = smoothedCoordinatesForTripFocus(
    trip,
    locations,
    stops,
    gaps,
  );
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