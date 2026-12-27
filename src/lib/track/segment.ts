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
  SIGNAL_GAP_S,
  STOP_MIN_DURATION_S,
  STOP_RADIUS_M,
  TRIP_SIMPLIFY_TOLERANCE_M,
} from "./constants";
import { filterLocations } from "./filter";

/** Minimum observed dwell (s) for a sparse-fix stay followed by a long quiet window. */
const SPARSE_STAY_MIN_DWELL_S = 3 * 60;
/** Max distance (m) of the first post-quiet fix from the cluster to count as leaving that stay. */
const SPARSE_STAY_DEPART_MAX_M = 500;
/** Max drift from a cluster's initial anchor (m) so slow walking cannot drag a stop forward. */
const STOP_ANCHOR_MAX_M = STOP_RADIUS_M * 1.5;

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

function distTo(loc: RecorderLocation, c: LatLon): number {
  return haversineMeters(loc.lat, loc.lon, c.lat, c.lon);
}

function buildStop(points: RecorderLocation[]): StopSegment {
  const c = weightedCentroid(
    points.map((p) => ({ lat: p.lat, lon: p.lon, acc: p.acc })),
  );
  const arriveTst = points[0]!.tst;
  const leaveTst = points[points.length - 1]!.tst;
  return {
    kind: "stop",
    id: `stop-${arriveTst}`,
    arriveTst,
    leaveTst,
    lat: c.lat,
    lon: c.lon,
    pointCount: points.length,
  };
}

function matchSimplifiedToTimestamps(
  source: RecorderLocation[],
  simplified: LatLon[],
): RecorderLocation[] {
  const matched: RecorderLocation[] = [];
  for (const s of simplified) {
    let best = source[0]!;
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

function buildTrip(
  points: RecorderLocation[],
  extra?: {
    leadAnchor?: LatLon;
    originStopId?: string;
    destStopId?: string;
  },
): TripSegment | null {
  if (points.length < 2) return null;
  const startTst = points[0]!.tst;
  const endTst = points[points.length - 1]!.tst;
  if (endTst <= startTst) return null;
  const coords: LatLon[] = points.map((p) => ({ lat: p.lat, lon: p.lon }));
  let distanceM = pathLengthM(coords);
  if (extra?.leadAnchor) {
    const leadGapM = haversineMeters(
      extra.leadAnchor.lat,
      extra.leadAnchor.lon,
      points[0]!.lat,
      points[0]!.lon,
    );
    if (leadGapM > STOP_RADIUS_M) {
      distanceM += leadGapM;
    }
  }
  if (distanceM <= 0) return null;
  const simplified = douglasPeucker(coords, TRIP_SIMPLIFY_TOLERANCE_M);
  const simplifiedPoints =
    simplified.length >= 2
      ? matchSimplifiedToTimestamps(points, simplified)
      : points;
  return {
    kind: "trip",
    id: `trip-${startTst}`,
    startTst,
    endTst,
    distanceM,
    pointTsts: simplifiedPoints.map((p) => p.tst),
    ...(extra?.originStopId ? { originStopId: extra.originStopId } : {}),
    ...(extra?.destStopId ? { destStopId: extra.destStopId } : {}),
  };
}

function buildGap(
  prev: RecorderLocation,
  next: RecorderLocation,
  gaps: GapSegment[],
): void {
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
    movedM: haversineMeters(prev.lat, prev.lon, next.lat, next.lon),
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

interface StopSpan {
  startIdx: number;
  endIdx: number; // inclusive
  stop: StopSegment;
}

/**
 * Simple stay-point segmentation on a single continuous run (no signal gaps):
 * 1. Find every stay cluster (dots sitting within STOP_RADIUS_M for >= STOP_MIN_DURATION_S,
 *    or >= 3 min followed by a long quiet window whose next dot is still nearby).
 * 2. Every span between consecutive stops (and any moving prefix/suffix) is one
 *    continuous trip — brief pauses never split a trip, and trips never overlap stops.
 */
/** Turnaround stop: two slow fixes >= 10 min apart, both far (>= 3 km) from where the trip started. */
const TURNAROUND_MIN_GAP_S = 10 * 60;
const TURNAROUND_MAX_MPH = 4;
const TURNAROUND_AREA_M = 1000;
const TURNAROUND_FAR_M = 3000;
/** Turnaround stop: the trip must later come back within this fraction of its farthest distance. */
const TURNAROUND_RETURN_FRACTION = 0.5;
/** Mid-trip errand stop: two slow fixes >= 15 min apart and close together. */
const ERRAND_MIN_GAP_S = 15 * 60;
const ERRAND_MAX_MPH = 3;
const ERRAND_AREA_M = 400;
const MPS_TO_MPH = 2.23694;

function mphBetween(a: RecorderLocation, b: RecorderLocation): number {
  const dt = b.tst - a.tst;
  return dt > 0 ? (distTo(a, b) / dt) * MPS_TO_MPH : 0;
}

/**
 * Brief stops that sparse Find My pings hide from the stay-point pass.
 * Looks only at fixes that are not already inside a detected stop.
 * 1. Turnaround: on an out-and-back trip, two slow fixes (>= 10 min apart, <= 4 mph,
 *    within 1 km of each other) that sit far (>= 3 km) from the trip start and near
 *    the farthest point, after which the trip heads back toward the start.
 * 2. Errand: two slow fixes >= 15 min apart, <= 3 mph, within 400 m of each other.
 * Short traffic lights (a few minutes) never qualify.
 */
function findBriefStops(
  run: RecorderLocation[],
  found: StopSpan[],
): StopSpan[] {
  const inFound = (idx: number) =>
    found.some((f) => idx >= f.startIdx && idx <= f.endIdx);
  const extra: StopSpan[] = [];
  const taken = (idx: number) =>
    inFound(idx) || extra.some((f) => idx >= f.startIdx && idx <= f.endIdx);

  for (let i = 0; i + 1 < run.length; i++) {
    if (taken(i) || taken(i + 1)) continue;
    const a = run[i]!;
    const b = run[i + 1]!;
    const dt = b.tst - a.tst;
    if (dt >= SIGNAL_GAP_S) continue;
    const apart = distTo(a, b);
    const mph = mphBetween(a, b);

    let hit = false;

    // 2. Mid-trip errand stop
    if (dt >= ERRAND_MIN_GAP_S && mph <= ERRAND_MAX_MPH && apart <= ERRAND_AREA_M) {
      hit = true;
    }

    // 1. Turnaround stop
    if (
      !hit &&
      dt >= TURNAROUND_MIN_GAP_S &&
      mph <= TURNAROUND_MAX_MPH &&
      apart <= TURNAROUND_AREA_M
    ) {
      // Enclosing moving window: from the end of the previous stop (or run start)
      // to the start of the next stop (or run end).
      let s = i;
      while (s > 0 && !inFound(s - 1)) s--;
      let e = i + 1;
      while (e < run.length - 1 && !inFound(e + 1)) e++;
      const origin = run[s]!;
      const dA = distTo(a, origin);
      const dB = distTo(b, origin);
      let far = 0;
      for (let k = s; k <= e; k++) far = Math.max(far, distTo(run[k]!, origin));
      const farPair = Math.max(dA, dB);
      const isFar =
        Math.min(dA, dB) >= TURNAROUND_FAR_M && farPair >= 0.7 * far;
      let returns = false;
      for (let k = i + 2; k <= e && !returns; k++) {
        if (distTo(run[k]!, origin) <= TURNAROUND_RETURN_FRACTION * farPair) {
          returns = true;
        }
      }
      if (isFar && returns) hit = true;
    }

    if (hit) {
      // Anchor on a real fix, not the midpoint: the two fixes can be several
      // blocks apart, and the midpoint can land on a place nobody visited.
      // Prefer the fix farther from the trip start (the turnaround point).
      const stop = buildStop([a, b]);
      let s = i;
      while (s > 0 && !inFound(s - 1)) s--;
      const origin = run[s]!;
      const anchor = distTo(a, origin) >= distTo(b, origin) ? a : b;
      stop.lat = anchor.lat;
      stop.lon = anchor.lon;
      extra.push({ startIdx: i, endIdx: i + 1, stop });
    }
  }
  return extra;
}

function segmentRun(
  run: RecorderLocation[],
  stops: StopSegment[],
  trips: TripSegment[],
): void {
  if (run.length === 0) return;

  const found: StopSpan[] = [];
  let i = 0;

  while (i < run.length) {
    const anchor = run[i]!;
    const cluster: RecorderLocation[] = [anchor];
    let centroid: LatLon = { lat: anchor.lat, lon: anchor.lon };
    let j = i + 1;

    while (j < run.length) {
      const p = run[j]!;
      if (
        distTo(p, centroid) <= STOP_RADIUS_M &&
        distTo(p, anchor) <= STOP_ANCHOR_MAX_M
      ) {
        cluster.push(p);
        centroid = weightedCentroid(
          cluster.map((q) => ({ lat: q.lat, lon: q.lon, acc: q.acc })),
        );
        j++;
        continue;
      }
      // 1-point GPS jitter tolerance: if a single fix strays outside the radius
      // and the very next fix returns inside, keep the stay intact.
      if (
        j + 1 < run.length &&
        distTo(run[j + 1]!, centroid) <= STOP_RADIUS_M &&
        distTo(run[j + 1]!, anchor) <= STOP_ANCHOR_MAX_M
      ) {
        j++;
        continue;
      }
      break;
    }

    const dwellS = cluster[cluster.length - 1]!.tst - cluster[0]!.tst;
    const nextPt = j < run.length ? run[j]! : null;
    const isNormalStop = dwellS >= STOP_MIN_DURATION_S;
    const isSparseStay =
      !isNormalStop &&
      cluster.length >= 2 &&
      dwellS >= SPARSE_STAY_MIN_DWELL_S &&
      nextPt !== null &&
      nextPt.tst - cluster[cluster.length - 1]!.tst >= STOP_MIN_DURATION_S &&
      distTo(nextPt, centroid) <= SPARSE_STAY_DEPART_MAX_M;

    if (isNormalStop || isSparseStay) {
      const lastInClusterIdx = j - 1;
      // Exclude a trailing stray skipped point if the last included point was earlier
      const actualEndIdx = run.lastIndexOf(cluster[cluster.length - 1]!, lastInClusterIdx);
      const stop = buildStop(cluster);
      found.push({ startIdx: i, endIdx: actualEndIdx, stop });
      stops.push(stop);
      i = actualEndIdx + 1;
    } else {
      i++;
    }
  }

  const brief = findBriefStops(run, found);
  if (brief.length > 0) {
    found.push(...brief);
    found.sort((x, y) => x.startIdx - y.startIdx);
    stops.push(...brief.map((b) => b.stop));
    stops.sort((x, y) => x.arriveTst - y.arriveTst);
  }

  if (found.length === 0) {
    // Pure moving run with no stops
    if (run.length >= 2) {
      const disp = haversineMeters(
        run[0]!.lat,
        run[0]!.lon,
        run[run.length - 1]!.lat,
        run[run.length - 1]!.lon,
      );
      if (disp > STOP_RADIUS_M) {
        const t = buildTrip(run);
        if (t) trips.push(t);
      }
    }
    return;
  }

  // Leading trip before first stop
  const firstStop = found[0]!;
  if (firstStop.startIdx > 0) {
    const leadPts = run.slice(0, firstStop.startIdx + 1);
    const t = buildTrip(leadPts, { destStopId: firstStop.stop.id });
    if (t) trips.push(t);
  }

  // One continuous trip between every pair of consecutive stops
  for (let k = 0; k < found.length - 1; k++) {
    const a = found[k]!;
    const b = found[k + 1]!;
    // Start at first departure fix after Stop A (strictly after A.leaveTst) and end at
    // Stop B's arrival fix (=== B.arriveTst). If there are no intermediate fixes, connect
    // A's last fix directly to B's first fix. Zero overlap in both cases.
    const between = run.slice(a.endIdx + 1, b.startIdx + 1);
    const tripPts =
      between.length >= 2 ? between : [run[a.endIdx]!, run[b.startIdx]!];
    const t = buildTrip(tripPts, {
      leadAnchor: between.length >= 2 ? a.stop : undefined,
      originStopId: a.stop.id,
      destStopId: b.stop.id,
    });
    if (t) trips.push(t);
  }

  // Trailing trip after last stop
  const lastStop = found[found.length - 1]!;
  if (lastStop.endIdx < run.length - 1) {
    const tailPts = run.slice(lastStop.endIdx + 1);
    if (tailPts.length >= 2) {
      const t = buildTrip(tailPts, {
        leadAnchor: lastStop.stop,
        originStopId: lastStop.stop.id,
      });
      if (t) trips.push(t);
    } else if (tailPts.length === 1) {
      const moved = haversineMeters(
        lastStop.stop.lat,
        lastStop.stop.lon,
        tailPts[0]!.lat,
        tailPts[0]!.lon,
      );
      if (moved > STOP_RADIUS_M * 2) {
        const t = buildTrip([run[lastStop.endIdx]!, tailPts[0]!], {
          originStopId: lastStop.stop.id,
        });
        if (t) trips.push(t);
      }
    }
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

  // Split into continuous runs separated by signal gaps (>= SIGNAL_GAP_S)
  let runStart = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const loc = sorted[i]!;
    if (loc.tst - prev.tst >= SIGNAL_GAP_S) {
      segmentRun(sorted.slice(runStart, i), stops, trips);
      buildGap(prev, loc, gaps);
      runStart = i;
    }
  }
  segmentRun(sorted.slice(runStart), stops, trips);

  const nowTst = options?.nowTst ?? Math.floor(Date.now() / 1000);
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
