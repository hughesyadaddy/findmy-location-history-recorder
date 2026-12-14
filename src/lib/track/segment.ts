import { haversineMeters, sumPathDistanceMeters } from "@/lib/geo/haversine";
import type { TrackPoint } from "@/lib/track/filter";

/** Radius within which points count as the same place for a stop. */
export const STOP_RADIUS_M = 120;
/** Minimum dwell time to classify as a stop. */
export const STOP_MIN_DURATION_S = 12 * 60;
/** Speed below this (m/s) suggests stationary; ~3.6 km/h */
export const STOP_MAX_SPEED_MPS = 1.0;

export interface Stop {
  kind: "stop";
  id: string;
  arriveTst: number;
  leaveTst: number;
  lat: number;
  lon: number;
  placeLabel: string;
  pointCount: number;
}

export interface Trip {
  kind: "trip";
  id: string;
  startTst: number;
  endTst: number;
  distanceM: number;
  points: TrackPoint[];
}

export type TimelineItem = Stop | Trip;

export interface SegmentTimeline {
  segmentIndex: number;
  items: TimelineItem[];
  points: TrackPoint[];
}

function inferPlaceLabel(points: TrackPoint[]): string {
  const withAddr = points.find((p) => p.addr?.trim());
  if (withAddr?.addr) return withAddr.addr;
  if (points.length === 0) return "Unknown place";
  return `${points[0].lat.toFixed(4)}, ${points[0].lon.toFixed(4)}`;
}

function centroid(points: TrackPoint[]): { lat: number; lon: number } {
  const lat = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const lon = points.reduce((s, p) => s + p.lon, 0) / points.length;
  return { lat, lon };
}

/**
 * Greedy stop detection: expand a window while points stay within STOP_RADIUS_M
 * of the window centroid and span at least STOP_MIN_DURATION_S.
 */
export function detectStopsInSegment(
  points: TrackPoint[],
  segmentIndex: number,
): Stop[] {
  if (points.length < 2) return [];

  const stops: Stop[] = [];
  let i = 0;

  while (i < points.length) {
    let j = i + 1;
    let cluster = [points[i]];

    while (j < points.length) {
      const trial = [...cluster, points[j]];
      const { lat, lon } = centroid(trial);
      const allNear = trial.every(
        (p) => haversineMeters(p.lat, p.lon, lat, lon) <= STOP_RADIUS_M,
      );
      if (!allNear) break;
      cluster = trial;
      j++;
    }

    const duration = cluster[cluster.length - 1].tst - cluster[0].tst;
    const slowEnough =
      cluster.length >= 3 ||
      duration >= STOP_MIN_DURATION_S;

    if (duration >= STOP_MIN_DURATION_S && slowEnough) {
      const { lat, lon } = centroid(cluster);
      stops.push({
        kind: "stop",
        id: `s-${segmentIndex}-${stops.length}`,
        arriveTst: cluster[0].tst,
        leaveTst: cluster[cluster.length - 1].tst,
        lat,
        lon,
        placeLabel: inferPlaceLabel(cluster),
        pointCount: cluster.length,
      });
      i = j;
    } else {
      i++;
    }
  }

  return stops;
}

export function buildTimelineForSegment(
  points: TrackPoint[],
  segmentIndex: number,
): SegmentTimeline {
  if (points.length === 0) {
    return { segmentIndex, items: [], points: [] };
  }

  const stops = detectStopsInSegment(points, segmentIndex);
  const items: TimelineItem[] = [];

  let cursor = 0;
  let stopIdx = 0;

  const pushTrip = (from: number, to: number, id: string) => {
    if (to <= from) return;
    const slice = points.slice(from, to + 1);
    if (slice.length < 2) return;
    items.push({
      kind: "trip",
      id,
      startTst: slice[0].tst,
      endTst: slice[slice.length - 1].tst,
      distanceM: sumPathDistanceMeters(slice),
      points: slice,
    });
  };

  while (stopIdx < stops.length) {
    const stop = stops[stopIdx];
    const stopStartIdx = points.findIndex((p) => p.tst >= stop.arriveTst);
    const stopEndIdx = points.findIndex((p) => p.tst >= stop.leaveTst);

    if (stopStartIdx > cursor) {
      pushTrip(cursor, stopStartIdx - 1, `t-${segmentIndex}-${items.length}`);
    }

    items.push(stop);
    cursor = stopEndIdx >= 0 ? stopEndIdx + 1 : stopStartIdx + stop.pointCount;
    stopIdx++;
  }

  if (cursor < points.length - 1) {
    pushTrip(cursor, points.length - 1, `t-${segmentIndex}-${items.length}`);
  }

  if (items.length === 0 && points.length >= 2) {
    items.push({
      kind: "trip",
      id: `t-${segmentIndex}-0`,
      startTst: points[0].tst,
      endTst: points[points.length - 1].tst,
      distanceM: sumPathDistanceMeters(points),
      points,
    });
  }

  return { segmentIndex, items, points };
}

export function buildFullTimeline(segments: TrackPoint[][]): SegmentTimeline[] {
  return segments.map((seg, idx) => buildTimelineForSegment(seg, idx));
}