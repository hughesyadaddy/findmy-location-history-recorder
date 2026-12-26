import type {
  GapSegment,
  RecorderLocation,
  StopSegment,
  TripSegment,
} from "@/types/contracts";
import { haversineMeters, pathLengthM, weightedCentroid } from "@/lib/geo/distance";
import {
  DRIFT_MAX_AVG_SPEED_KMH,
  DRIFT_MAX_GOOD_SEGMENT_KMH,
  DRIFT_MAX_EXCURSION_M,
  DRIFT_MAX_PATH_M,
  STOP_MIN_DURATION_S,
  STOP_RADIUS_M,
} from "./constants";

/**
 * Post-segmentation cleanup of stationary "drift" travel rows.
 *
 * Main's segmenter is left untouched (trip/stop boundaries are identical).
 * This pass only:
 *  1. collapses drift trips that start and end at the same place, are tiny or
 *     very slow, and have no fast good-accuracy segment, merging the
 *     surrounding stops into one (centroids unchanged), and
 *  2. restores short arrival stays that main dropped (< STOP_MIN_DURATION_S)
 *     only when they directly precede a collapsed drift excursion that came
 *     back to the same place.
 */

const LINK_SLACK_S = 120;
const GOOD_ACC_M = 50;

export interface DriftCollapseResult {
  stops: StopSegment[];
  trips: TripSegment[];
}

function dist(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return haversineMeters(a.lat, a.lon, b.lat, b.lon);
}

function pointsBetween(
  filtered: readonly RecorderLocation[],
  fromTst: number,
  toTst: number,
): RecorderLocation[] {
  return filtered
    .filter((p) => p.tst >= fromTst && p.tst <= toTst)
    .sort((a, b) => a.tst - b.tst);
}

function maxGoodSegmentKmh(points: readonly RecorderLocation[]): number {
  let max = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const good = (a.acc == null || a.acc < GOOD_ACC_M) && (b.acc == null || b.acc < GOOD_ACC_M);
    if (!good) continue;
    const dt = b.tst - a.tst;
    if (dt <= 0) continue;
    max = Math.max(max, (dist(a, b) / 1000) / (dt / 3600));
  }
  return max;
}

/** Previous stop: latest stop that left at or before the trip start (+slack). */
function prevStopFor(trip: TripSegment, stops: readonly StopSegment[]): StopSegment | null {
  let prev: StopSegment | null = null;
  for (const s of stops) {
    if (s.leaveTst <= trip.startTst + LINK_SLACK_S) {
      if (!prev || s.leaveTst > prev.leaveTst) prev = s;
    }
  }
  return prev;
}

/** Next stop: earliest stop that starts at or after the trip end (-slack). */
function nextStopFor(trip: TripSegment, stops: readonly StopSegment[]): StopSegment | null {
  for (const s of [...stops].sort((a, b) => a.arriveTst - b.arriveTst)) {
    if (s.arriveTst >= trip.endTst - LINK_SLACK_S) return s;
  }
  return null;
}

/**
 * Destination stop: a stop that contains the trip end (main's trips end on the
 * arrival fixes, so the destination often starts before the trip end), else the
 * next stop.
 */
function destStopFor(trip: TripSegment, stops: readonly StopSegment[]): StopSegment | null {
  const sorted = [...stops].sort((a, b) => a.arriveTst - b.arriveTst);
  for (const s of sorted) {
    if (s.arriveTst <= trip.endTst + LINK_SLACK_S && s.leaveTst >= trip.endTst - LINK_SLACK_S) {
      return s;
    }
  }
  return nextStopFor(trip, sorted);
}

function gapBetween(gaps: readonly GapSegment[], fromTst: number, toTst: number): boolean {
  return gaps.some((g) => g.startTst >= fromTst - LINK_SLACK_S && g.endTst <= toTst + LINK_SLACK_S);
}

/**
 * Drift = starts and ends at the same place, tiny path or very slow, and no
 * fast good-accuracy segment. "Same place" needs the trip's own first and last
 * fixes within STOP_RADIUS, plus neighbouring stops (when present) at the same
 * place. A trip that ends somewhere else is never drift.
 */
export function isDriftTrip(
  trip: TripSegment,
  filtered: readonly RecorderLocation[],
  prev: StopSegment | null,
  dest: StopSegment | null,
): boolean {
  const pts = pointsBetween(filtered, trip.startTst, trip.endTst);
  if (pts.length < 2) return false;
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  const neighboursSamePlace = !!prev && !!dest && dist(prev, dest) <= STOP_RADIUS_M;
  if (!neighboursSamePlace && dist(first, last) > STOP_RADIUS_M) return false;
  // Neighbouring stops at different places are fine when the trip itself starts
  // and ends at the same place; only that place is extended, never merged.
  if (prev && dest && dist(prev, dest) > STOP_RADIUS_M && dist(first, last) > STOP_RADIUS_M) return false;
  if (dest && dist(last, dest) > STOP_RADIUS_M) return false;
  // After arriving somewhere new, main can emit the arrival stay as a travel row
  // before the stop starts. Allow that when the trip returns to its own start and
  // ends at the destination stop.
  const arrivesAtDest = !!dest && dist(first, last) <= STOP_RADIUS_M && dist(last, dest) <= STOP_RADIUS_M;
  if (prev && !arrivesAtDest && dist(first, prev) > STOP_RADIUS_M + DRIFT_MAX_PATH_M) return false;

  const durationS = Math.max(1, trip.endTst - trip.startTst);
  const pathM =
    trip.distanceM > 0
      ? trip.distanceM
      : pathLengthM(pts.map((p) => ({ lat: p.lat, lon: p.lon })));
  const avgKmh = (pathM / 1000) / (durationS / 3600);
  if (!(pathM < DRIFT_MAX_PATH_M || avgKmh < DRIFT_MAX_AVG_SPEED_KMH)) return false;
  if (maxGoodSegmentKmh(pts) > DRIFT_MAX_GOOD_SEGMENT_KMH) return false;
  // A slow path of 300 m or more that goes well beyond the stop radius is a real
  // out-and-back outing, not stationary drift.
  if (pathM >= DRIFT_MAX_PATH_M) {
    const anchor = dest ?? prev;
    const maxExcursionM = Math.max(
      ...pts.map((p) => Math.max(dist(p, first), anchor ? dist(p, anchor) : 0)),
    );
    if (maxExcursionM > DRIFT_MAX_EXCURSION_M) return false;
  }
  return true;
}

function mergeStops(a: StopSegment, b: StopSegment): StopSegment {
  const first = a.arriveTst <= b.arriveTst ? a : b;
  return {
    ...first,
    arriveTst: Math.min(a.arriveTst, b.arriveTst),
    leaveTst: Math.max(a.leaveTst, b.leaveTst),
    pointCount: (a.pointCount ?? 0) + (b.pointCount ?? 0),
  };
}

/**
 * Short arrival stay right before a collapsed drift trip: trailing run of
 * fixes at the drift place, ending before the drift starts, shorter than
 * STOP_MIN_DURATION_S (otherwise main would have kept it).
 */
function shortArrivalBefore(
  drift: TripSegment,
  place: { lat: number; lon: number },
  stops: readonly StopSegment[],
  trips: readonly TripSegment[],
  gaps: readonly GapSegment[],
  filtered: readonly RecorderLocation[],
): StopSegment | null {
  let windowStart = -Infinity;
  for (const s of stops) {
    if (s.leaveTst <= drift.startTst) windowStart = Math.max(windowStart, s.leaveTst);
  }
  for (const g of gaps) {
    if (g.endTst <= drift.startTst) windowStart = Math.max(windowStart, g.endTst);
  }
  const before = filtered
    .filter((p) => p.tst > windowStart && p.tst < drift.startTst)
    .sort((a, b) => a.tst - b.tst);
  const run: RecorderLocation[] = [];
  for (let i = before.length - 1; i >= 0; i--) {
    const p = before[i]!;
    if (dist(p, place) <= STOP_RADIUS_M) run.unshift(p);
    else break;
  }
  if (run.length === 0) return null;
  const arriveTst = run[0]!.tst;
  const leaveTst = run[run.length - 1]!.tst;
  if (leaveTst - arriveTst >= STOP_MIN_DURATION_S) return null;
  if (stops.some((s) => s.arriveTst <= leaveTst && s.leaveTst >= arriveTst)) return null;
  const c = weightedCentroid(run.map((p) => ({ lat: p.lat, lon: p.lon, acc: p.acc })));
  if (dist(c, place) > STOP_RADIUS_M) return null;
  return {
    kind: "stop",
    id: "stop-" + arriveTst,
    arriveTst,
    leaveTst,
    lat: c.lat,
    lon: c.lon,
    pointCount: run.length,
  };
}

function isSlowDriftLeg(
  trip: TripSegment,
  filtered: readonly RecorderLocation[],
): boolean {
  const pts = pointsBetween(filtered, trip.startTst, trip.endTst);
  if (pts.length < 2) return false;
  const durationS = Math.max(1, trip.endTst - trip.startTst);
  const pathM =
    trip.distanceM > 0
      ? trip.distanceM
      : pathLengthM(pts.map((p) => ({ lat: p.lat, lon: p.lon })));
  const avgKmh = (pathM / 1000) / (durationS / 3600);
  return avgKmh < DRIFT_MAX_AVG_SPEED_KMH && maxGoodSegmentKmh(pts) <= DRIFT_MAX_GOOD_SEGMENT_KMH;
}

export function collapseDriftTrips(
  stopsIn: readonly StopSegment[],
  tripsIn: readonly TripSegment[],
  gaps: readonly GapSegment[],
  filtered: readonly RecorderLocation[],
): DriftCollapseResult {
  let stops = [...stopsIn].sort((a, b) => a.arriveTst - b.arriveTst);
  let trips = [...tripsIn].sort((a, b) => a.startTst - b.startTst);

  // Collapse an isolated cell-tower offset stop (within DRIFT_MAX_EXCURSION_M of
  // home, reached and left at < DRIFT_MAX_AVG_SPEED_KMH) back into the home stop.
  for (let idx = 0; idx < stops.length; idx++) {
    const mid = stops[idx]!;
    const next = stops[idx + 1];
    if (!next) continue;
    if (dist(mid, next) > DRIFT_MAX_EXCURSION_M || dist(mid, next) <= STOP_RADIUS_M) continue;
    const outTrip = trips.find(
      (t) => t.startTst >= mid.leaveTst - LINK_SLACK_S && t.endTst <= next.arriveTst + LINK_SLACK_S,
    );
    if (!outTrip || gapBetween(gaps, mid.leaveTst, next.arriveTst)) continue;
    if (!isSlowDriftLeg(outTrip, filtered)) continue;
    const prev = idx > 0 ? stops[idx - 1]! : null;
    const sameAsPrev = !!prev && dist(prev, next) <= STOP_RADIUS_M;
    const restoredPrev = !sameAsPrev
      ? shortArrivalBefore(
          { ...outTrip, startTst: mid.arriveTst, endTst: mid.leaveTst },
          next,
          stops,
          trips,
          gaps,
          filtered,
        )
      : null;
    const anchorPrev = sameAsPrev ? prev : restoredPrev;
    if (!anchorPrev) continue;
    const inTrip = trips.find(
      (t) => t.startTst >= anchorPrev.leaveTst - LINK_SLACK_S && t.endTst <= mid.arriveTst + LINK_SLACK_S,
    );
    // For a restored short arrival before mid, the incoming trip to mid may cover the whole commute + drift;
    // trim it to end at anchorPrev.arriveTst if it starts elsewhere, or drop it if it's a slow drift leg.
    const dropIds = new Set<string>([outTrip.id]);
    if (inTrip && isSlowDriftLeg(inTrip, filtered)) {
      dropIds.add(inTrip.id);
    } else if (restoredPrev) {
      // Trim the incoming commute trip to end at the restored arrival stop
      trips = trips.map((t) => {
        if (t.endTst === mid.arriveTst && t.startTst < restoredPrev.arriveTst) {
          const trimmedPts = pointsBetween(filtered, t.startTst, restoredPrev.arriveTst);
          if (trimmedPts.length >= 2) {
            return {
              ...t,
              endTst: restoredPrev.arriveTst,
              distanceM: pathLengthM(trimmedPts.map((p) => ({ lat: p.lat, lon: p.lon }))),
              pointTsts: trimmedPts.map((p) => p.tst),
            };
          }
        }
        return t;
      });
    } else {
      continue;
    }
    const mergedHome: StopSegment = {
      ...next,
      arriveTst: Math.min(anchorPrev.arriveTst, next.arriveTst),
      leaveTst: Math.max(anchorPrev.leaveTst, next.leaveTst),
      pointCount: (anchorPrev.pointCount ?? 0) + (next.pointCount ?? 0),
    };
    stops = stops
      .filter((s) => s.id !== mid.id && s.id !== next.id && (!sameAsPrev || s.id !== prev!.id))
      .concat(mergedHome)
      .sort((a, b) => a.arriveTst - b.arriveTst);
    trips = trips.filter((t) => !dropIds.has(t.id));
    idx = -1; // restart scan cleanly
  }

  const kept: TripSegment[] = [];

  for (const trip of trips) {
    let prev = prevStopFor(trip, stops);
    const dest = destStopFor(trip, stops);
    const separatedByGap = dest ? gapBetween(gaps, trip.endTst, dest.arriveTst) : false;
    if (separatedByGap) {
      kept.push(trip);
      continue;
    }

    // If the previous stop is missing or elsewhere, the arrival stay before
    // this trip may have been dropped by main's MIN_STOP rule. Restore it only
    // when it sits at the place this trip ends, then judge drift from there.
    let restoredId: string | null = null;
    if (dest && (!prev || dist(prev, dest) > STOP_RADIUS_M)) {
      const restored = shortArrivalBefore(trip, dest, stopsIn, tripsIn, gaps, filtered);
      if (restored && (!prev || restored.arriveTst > prev.leaveTst)) {
        stops.push(restored);
        prev = restored;
        restoredId = restored.id;
      }
    }

    if (!isDriftTrip(trip, filtered, prev, dest)) {
      if (restoredId) stops = stops.filter((s) => s.id !== restoredId);
      kept.push(trip);
      continue;
    }
    const origin = prev;

    if (origin && dest && origin.id !== dest.id && dist(origin, dest) <= STOP_RADIUS_M) {
      const merged = mergeStops(origin, dest);
      stops = stops.filter((s) => s.id !== origin!.id && s.id !== dest.id);
      stops.push({ ...merged, leaveTst: Math.max(merged.leaveTst, trip.endTst) });
    } else if (dest && dist(pointsBetween(filtered, trip.startTst, trip.endTst).at(-1) ?? dest, dest) <= STOP_RADIUS_M) {
      stops = stops.map((s) =>
        s.id === dest.id ? { ...s, arriveTst: Math.min(s.arriveTst, trip.startTst) } : s,
      );
    } else if (origin && dist(origin, pointsBetween(filtered, trip.startTst, trip.endTst)[0] ?? origin) <= STOP_RADIUS_M + DRIFT_MAX_PATH_M) {
      stops = stops.map((s) =>
        s.id === origin!.id ? { ...s, leaveTst: Math.max(s.leaveTst, trip.endTst) } : s,
      );
    }
    stops.sort((a, b) => a.arriveTst - b.arriveTst);
  }

  const MAX_ORIGIN_LINK_DIST_M = 1200;
  const MAX_DEST_LINK_DIST_M = 500;
  const linked = kept.map((trip) => {
    const pts = pointsBetween(filtered, trip.startTst, trip.endTst);
    const firstPt = pts[0];
    const lastPt = pts.at(-1);
    const rawOrigin = prevStopFor(trip, stops);
    const rawDest = destStopFor(trip, stops);
    const originStop =
      rawOrigin && (!firstPt || dist(firstPt, rawOrigin) <= MAX_ORIGIN_LINK_DIST_M)
        ? rawOrigin
        : null;
    const destStop =
      rawDest && (!lastPt || dist(lastPt, rawDest) <= MAX_DEST_LINK_DIST_M)
        ? rawDest
        : null;
    return {
      ...trip,
      ...(originStop ? { originStopId: originStop.id } : {}),
      ...(destStop ? { destStopId: destStop.id } : {}),
    };
  });

  return { stops: stops.sort((a, b) => a.arriveTst - b.arriveTst), trips: linked };
}
