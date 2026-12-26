import type {
  GapSegment,
  RecorderLocation,
  StopSegment,
  TripSegment,
} from "@/types/contracts";
import {
  douglasPeucker,
  haversineMeters,
  pathLengthM,
  weightedCentroid,
  type LatLon,
} from "@/lib/geo/distance";
import {
  DRIFT_MAX_EXCURSION_M,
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
  gaps: GapSegment[];
}

export interface SegmentOptions {
  /** Wall clock for trailing ongoing gap (unix s). */
  nowTst?: number;
  /** When true and last fix is stale, append an ongoing gap to now. */
  rangeIncludesNow?: boolean;
}

function distToCentroid(loc: RecorderLocation, c: LatLon): number {
  return haversineMeters(loc.lat, loc.lon, c.lat, c.lon);
}

function trimPointsThrough(
  points: RecorderLocation[],
  endTst: number,
): RecorderLocation[] {
  return points.filter((p) => p.tst <= endTst);
}

function finalizeStop(pending: PendingStop, leaveTst?: number): StopSegment | null {
  if (pending.points.length === 0) return null;
  const leave = leaveTst ?? pending.points[pending.points.length - 1]!.tst;
  const duration = leave - pending.arriveTst;
  if (duration < STOP_MIN_DURATION_S) return null;
  const c = weightedCentroid(
    pending.points.map((p) => ({ lat: p.lat, lon: p.lon, acc: p.acc })),
  );
  return {
    kind: "stop",
    id: `stop-${pending.arriveTst}`,
    arriveTst: pending.arriveTst,
    leaveTst: leave,
    lat: c.lat,
    lon: c.lon,
    pointCount: pending.points.length,
  };
}

function finalizeTrip(pending: PendingTrip, endTst?: number): TripSegment | null {
  const points =
    endTst !== undefined
      ? trimPointsThrough(pending.points, endTst)
      : pending.points;
  if (points.length < 2) return null;
  const end = endTst ?? points[points.length - 1]!.tst;
  const coords: LatLon[] = points.map((p) => ({
    lat: p.lat,
    lon: p.lon,
  }));
  const simplified = douglasPeucker(coords, TRIP_SIMPLIFY_TOLERANCE_M);
  const simplifiedPoints =
    simplified.length >= 2
      ? matchSimplifiedToTimestamps(points, simplified)
      : points;
  const pointTsts = simplifiedPoints.map((p) => p.tst);
  return {
    kind: "trip",
    id: `trip-${pending.startTst}`,
    startTst: pending.startTst,
    endTst: end,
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

function buildGap(
  prev: RecorderLocation,
  next: RecorderLocation,
  gaps: GapSegment[],
): void {
  const movedM = haversineMeters(prev.lat, prev.lon, next.lat, next.lon);
  gaps.push({
    kind: "gap",
    id: `gap-${prev.tst}`,
    startTst: prev.tst,
    endTst: next.tst,
    durationS: next.tst - prev.tst,
    fromLat: prev.lat,
    fromLon: prev.lon,
    toLat: next.lat,
    toLon: next.lon,
    movedM,
  });
}

function buildOngoingGap(
  last: RecorderLocation,
  nowTst: number,
  gaps: GapSegment[],
): void {
  gaps.push({
    kind: "gap",
    id: `gap-ongoing-${last.tst}`,
    startTst: last.tst,
    endTst: nowTst,
    durationS: nowTst - last.tst,
    fromLat: last.lat,
    fromLon: last.lon,
    toLat: last.lat,
    toLon: last.lon,
    movedM: 0,
    ongoing: true,
  });
}

function closeForSignalGap(
  mode: SegmentMode,
  prev: RecorderLocation,
  stops: StopSegment[],
  trips: TripSegment[],
): void {
  if (mode.kind === "trip") {
    mode.data.points = trimPointsThrough(mode.data.points, prev.tst);
    const t = finalizeTrip(mode.data, prev.tst);
    if (t) trips.push(t);
  } else {
    mode.data.points = trimPointsThrough(mode.data.points, prev.tst);
    const seg = finalizeStop(mode.data, prev.tst);
    if (seg) stops.push(seg);
  }
}

export function segmentFilteredPoints(
  points: RecorderLocation[],
  options?: SegmentOptions,
): SegmentResult {
  const sorted = [...points].sort((a, b) => a.tst - b.tst);
  if (sorted.length === 0) {
    return { stops: [], trips: [], gaps: [] };
  }

  const stops: StopSegment[] = [];
  const trips: TripSegment[] = [];
  const gaps: GapSegment[] = [];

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

  const emitStop = (pending: PendingStop, leaveTst?: number) => {
    const seg = finalizeStop(pending, leaveTst);
    if (seg) stops.push(seg);
  };

  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const loc = sorted[i];
    if (loc.tst - prev.tst >= SIGNAL_GAP_S) {
      closeForSignalGap(mode, prev, stops, trips);
      buildGap(prev, loc, gaps);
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
          // End the trip at the arrival fix (enterBuffer[0]) so trip.endTst === stop.arriveTst
          // and the trip never overlaps the subsequent stop's dwell window.
          const arrival = enterBuffer[0]!;
          activeTrip.points.push(arrival);
          const finished = finalizeTrip(activeTrip, arrival.tst);
          if (finished) trips.push(finished);
          mode = {
            kind: "stop",
            data: {
              points: [...enterBuffer],
              centroid: c,
              arriveTst: arrival.tst,
            },
          };
          enterBuffer = [];
          prev = loc;
          continue;
        }
        // Slide by 1 so every consecutive pair of fixes is tested for stop clustering.
        activeTrip.points.push(enterBuffer.shift()!);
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
        const emitted = finalizeStop(activeStop);
        if (emitted) stops.push(emitted);
        const outCentroid = weightedCentroid(
          outsideBuffer.map((p) => ({ lat: p.lat, lon: p.lon, acc: p.acc })),
        );
        const outMovedM = haversineMeters(
          activeStop.centroid.lat,
          activeStop.centroid.lon,
          outCentroid.lat,
          outCentroid.lon,
        );
        const outClustered =
          outMovedM > DRIFT_MAX_EXCURSION_M &&
          outsideBuffer.every(
            (p) => distToCentroid(p, outCentroid) <= STOP_RADIUS_M,
          );
        if (outClustered) {
          // outsideBuffer is already stationary at a new stop (e.g. two fixes 35 min apart
          // at the destination). Connect travel to outsideBuffer[0] without overlapping,
          // and enter the new stop immediately.
          const arrival = outsideBuffer[0]!;
          const prevTrip = trips.at(-1);
          if (!emitted && prevTrip && prevTrip.endTst === activeStop.arriveTst) {
            // Short pause (< STOP_MIN_DURATION_S) was dropped right after a trip;
            // extend that trip smoothly through the pause to the new arrival fix.
            const extendedPts = [
              ...sorted.filter((p) => p.tst >= prevTrip.startTst && p.tst <= prevTrip.endTst),
              ...activeStop.points.filter((p) => p.tst > prevTrip.endTst),
              arrival,
            ];
            const extended = finalizeTrip(
              { points: extendedPts, startTst: prevTrip.startTst },
              arrival.tst,
            );
            if (extended) trips[trips.length - 1] = extended;
          } else {
            const depart = activeStop.points[activeStop.points.length - 1]!;
            const conn = finalizeTrip(
              { points: [depart, arrival], startTst: depart.tst },
              arrival.tst,
            );
            if (conn) trips.push(conn);
          }
          mode = {
            kind: "stop",
            data: {
              points: [...outsideBuffer],
              centroid: outCentroid,
              arriveTst: arrival.tst,
            },
          };
          outsideBuffer = [];
          enterBuffer = [];
        } else {
          const tripPoints = [...outsideBuffer];
          mode = {
            kind: "trip",
            data: {
              points: tripPoints,
              startTst: tripPoints[0]!.tst,
            },
          };
          outsideBuffer = [];
          enterBuffer = [];
        }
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

  const nowTst =
    options?.nowTst ?? Math.floor(Date.now() / 1000);
  const last = sorted[sorted.length - 1]!;
  if (
    options?.rangeIncludesNow &&
    nowTst - last.tst >= SIGNAL_GAP_S &&
    !gaps.some((g) => g.ongoing)
  ) {
    buildOngoingGap(last, nowTst, gaps);
  }

  return { stops, trips, gaps };
}

export function segmentLocations(
  locations: RecorderLocation[],
  options?: SegmentOptions,
): SegmentResult {
  return segmentFilteredPoints(filterLocations(locations), options);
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