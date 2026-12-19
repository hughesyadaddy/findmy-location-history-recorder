import type { RecorderLocation, StopSegment, TripSegment } from "@/types/contracts";
import {
  douglasPeucker,
  haversineMeters,
  pathLengthM,
  weightedCentroid,
  type LatLon,
} from "@/lib/geo/distance";
import {
  SIGNAL_GAP_S,
  STOP_MIN_DURATION_S,
  STOP_RADIUS_M,
  TRAVEL_DEBOUNCE_POINTS,
  TRIP_SIMPLIFY_TOLERANCE_M,
} from "./constants";
import { filterLocations } from "./filter";

interface PendingStop {
  points: RecorderLocation[];
  centroid: LatLon;
  arriveTst: number;
}

interface PendingTrip {
  points: RecorderLocation[];
  startTst: number;
}

type SegmentMode =
  | { kind: "stop"; data: PendingStop }
  | { kind: "trip"; data: PendingTrip };

export interface SegmentResult {
  stops: StopSegment[];
  trips: TripSegment[];
  signalGapIds: string[];
}

function distToCentroid(loc: RecorderLocation, c: LatLon): number {
  return haversineMeters(loc.lat, loc.lon, c.lat, c.lon);
}

function finalizeStop(pending: PendingStop): StopSegment | null {
  if (pending.points.length === 0) return null;
  const leaveTst = pending.points[pending.points.length - 1].tst;
  const duration = leaveTst - pending.arriveTst;
  if (duration < STOP_MIN_DURATION_S) return null;
  const c = weightedCentroid(
    pending.points.map((p) => ({ lat: p.lat, lon: p.lon, acc: p.acc })),
  );
  return {
    kind: "stop",
    id: `stop-${pending.arriveTst}`,
    arriveTst: pending.arriveTst,
    leaveTst,
    lat: c.lat,
    lon: c.lon,
    pointCount: pending.points.length,
  };
}

function finalizeTrip(pending: PendingTrip): TripSegment | null {
  if (pending.points.length < 2) return null;
  const endTst = pending.points[pending.points.length - 1].tst;
  const coords: LatLon[] = pending.points.map((p) => ({
    lat: p.lat,
    lon: p.lon,
  }));
  const simplified = douglasPeucker(coords, TRIP_SIMPLIFY_TOLERANCE_M);
  const simplifiedPoints =
    simplified.length >= 2
      ? matchSimplifiedToTimestamps(pending.points, simplified)
      : pending.points;
  const pointTsts = simplifiedPoints.map((p) => p.tst);
  return {
    kind: "trip",
    id: `trip-${pending.startTst}`,
    startTst: pending.startTst,
    endTst,
    distanceM: pathLengthM(coords),
    pointTsts,
  };
}

function matchSimplifiedToTimestamps(
  source: RecorderLocation[],
  simplified: LatLon[],
): RecorderLocation[] {
  const matched: RecorderLocation[] = [];
  for (const s of simplified) {
    let best = source[0];
    let bestD = Infinity;
    for (const p of source) {
      const d = haversineMeters(s.lat, s.lon, p.lat, p.lon);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    const last = matched[matched.length - 1];
    if (!last || last.tst !== best.tst) matched.push(best);
  }
  return matched.length >= 2 ? matched : source;
}

function refreshCentroid(stop: PendingStop): void {
  stop.centroid = weightedCentroid(
    stop.points.map((p) => ({ lat: p.lat, lon: p.lon, acc: p.acc })),
  );
}

export function segmentFilteredPoints(
  points: RecorderLocation[],
): SegmentResult {
  const sorted = [...points].sort((a, b) => a.tst - b.tst);
  if (sorted.length === 0) {
    return { stops: [], trips: [], signalGapIds: [] };
  }

  const stops: StopSegment[] = [];
  const trips: TripSegment[] = [];
  const signalGapIds: string[] = [];

  let mode: SegmentMode = {
    kind: "stop",
    data: {
      points: [sorted[0]],
      centroid: { lat: sorted[0].lat, lon: sorted[0].lon },
      arriveTst: sorted[0].tst,
    },
  };
  let outsideBuffer: RecorderLocation[] = [];
  let enterBuffer: RecorderLocation[] = [];

  const emitStop = (pending: PendingStop) => {
    const seg = finalizeStop(pending);
    if (seg) stops.push(seg);
  };

  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const loc = sorted[i];
    if (loc.tst - prev.tst >= SIGNAL_GAP_S) {
      signalGapIds.push(`gap-${prev.tst}`);
      if (mode.kind === "trip") {
        const t = finalizeTrip(mode.data);
        if (t) trips.push(t);
      } else {
        emitStop(mode.data);
      }
      mode = {
        kind: "stop",
        data: {
          points: [loc],
          centroid: { lat: loc.lat, lon: loc.lon },
          arriveTst: loc.tst,
        },
      };
      outsideBuffer = [];
      enterBuffer = [];
      prev = loc;
      continue;
    }

    if (mode.kind === "trip") {
      const activeTrip = mode.data;
      enterBuffer.push(loc);
      if (enterBuffer.length >= TRAVEL_DEBOUNCE_POINTS) {
        const c = weightedCentroid(
          enterBuffer.map((p) => ({
            lat: p.lat,
            lon: p.lon,
            acc: p.acc,
          })),
        );
        const clustered = enterBuffer.every(
          (p) => distToCentroid(p, c) <= STOP_RADIUS_M,
        );
        if (clustered) {
          activeTrip.points.push(...enterBuffer);
          const finished = finalizeTrip(activeTrip);
          if (finished) trips.push(finished);
          mode = {
            kind: "stop",
            data: {
              points: [...enterBuffer],
              centroid: c,
              arriveTst: enterBuffer[0].tst,
            },
          };
          enterBuffer = [];
          prev = loc;
          continue;
        }
        activeTrip.points.push(...enterBuffer);
        enterBuffer = [];
      }
      prev = loc;
      continue;
    }

    const activeStop = mode.data;
    const d = distToCentroid(loc, activeStop.centroid);
    if (d <= STOP_RADIUS_M) {
      outsideBuffer = [];
      activeStop.points.push(loc);
      refreshCentroid(activeStop);
    } else {
      outsideBuffer.push(loc);
      if (outsideBuffer.length >= TRAVEL_DEBOUNCE_POINTS) {
        emitStop(activeStop);
        const tripPoints = [...outsideBuffer];
        mode = {
          kind: "trip",
          data: {
            points: tripPoints,
            startTst: tripPoints[0].tst,
          },
        };
        outsideBuffer = [];
        enterBuffer = [];
      }
    }

    prev = loc;
  }

  if (mode.kind === "trip") {
    if (enterBuffer.length) mode.data.points.push(...enterBuffer);
    const t = finalizeTrip(mode.data);
    if (t) trips.push(t);
  } else {
    emitStop(mode.data);
  }

  return { stops, trips, signalGapIds };
}

export function segmentLocations(
  locations: RecorderLocation[],
): SegmentResult {
  return segmentFilteredPoints(filterLocations(locations));
}

/** Simplified [lon, lat] pairs for map polylines (no per-point markers). */
export function tripPolylineCoordinates(
  trip: TripSegment,
  filtered: RecorderLocation[],
): [number, number][] {
  const byTst = new Map(filtered.map((p) => [p.tst, p]));
  const coords: [number, number][] = [];
  for (const tst of trip.pointTsts) {
    const p = byTst.get(tst);
    if (p) coords.push([p.lon, p.lat]);
  }
  if (coords.length >= 2) return coords;
  const inRange = filtered.filter(
    (p) => p.tst >= trip.startTst && p.tst <= trip.endTst,
  );
  const simplified = douglasPeucker(
    inRange.map((p) => ({ lat: p.lat, lon: p.lon })),
    TRIP_SIMPLIFY_TOLERANCE_M,
  );
  return simplified.map((p) => [p.lon, p.lat]);
}

export function tripDurationS(trip: TripSegment): number {
  return Math.max(0, trip.endTst - trip.startTst);
}