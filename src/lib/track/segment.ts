import { haversineMeters, sumPathDistanceMeters } from "@/lib/geo/haversine";
import type { TrackPoint } from "@/lib/track/filter";
import { isMovedSignalGap, STOP_RADIUS_M } from "@/lib/track/gaps";

export { STOP_RADIUS_M };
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

export interface SignalGap {
  kind: "signalGap";
  id: string;
  startTst: number;
  endTst: number;
  distanceM: number;
}

export type TimelineItem = Stop | Trip | SignalGap;

/** @deprecated Timeline is built on full point lists; use buildHistoryTimeline */
export interface SegmentTimeline {
  segmentIndex: number;
  items: TimelineItem[];
  points: TrackPoint[];
}

export function inferPlaceLabel(points: TrackPoint[]): string {
  const withAddr = points.find((p) => p.addr?.trim());
  if (withAddr?.addr) return withAddr.addr.trim();

  const withLocality = points.find((p) => p.locality?.trim());
  if (withLocality?.locality) {
    const cc = points.find((p) => p.cc?.trim())?.cc?.trim();
    return cc ? `${withLocality.locality.trim()}, ${cc}` : withLocality.locality.trim();
  }

  const withCc = points.find((p) => p.cc?.trim());
  if (withCc?.cc) return withCc.cc.trim();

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
 * Time gaps do not split a stop when points remain inside the radius.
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
      cluster.length >= 3 || duration >= STOP_MIN_DURATION_S;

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

function pushTrip(
  points: TrackPoint[],
  fromIdx: number,
  toIdx: number,
  items: TimelineItem[],
  idPrefix: string,
) {
  if (toIdx <= fromIdx) return;
  const slice = points.slice(fromIdx, toIdx + 1);
  if (slice.length < 2) return;
  items.push({
    kind: "trip",
    id: `${idPrefix}-${items.length}`,
    startTst: slice[0].tst,
    endTst: slice[slice.length - 1].tst,
    distanceM: sumPathDistanceMeters(slice),
    points: slice,
  });
}

function appendSpanWithGaps(
  points: TrackPoint[],
  fromIdx: number,
  toIdx: number,
  items: TimelineItem[],
  idPrefix: string,
) {
  if (toIdx < fromIdx) return;
  if (fromIdx === toIdx) return;

  let tripStart = fromIdx;
  for (let i = fromIdx; i < toIdx; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (isMovedSignalGap(a, b)) {
      pushTrip(points, tripStart, i, items, idPrefix);
      if (items[items.length - 1]?.kind === "signalGap") {
        tripStart = i + 1;
        continue;
      }
      items.push({
        kind: "signalGap",
        id: `g-${items.length}`,
        startTst: a.tst,
        endTst: b.tst,
        distanceM: haversineMeters(a.lat, a.lon, b.lat, b.lon),
      });
      tripStart = i + 1;
    }
  }
  pushTrip(points, tripStart, toIdx, items, idPrefix);
}

function dedupeConsecutiveSignalGaps(items: TimelineItem[]): TimelineItem[] {
  const out: TimelineItem[] = [];
  for (const item of items) {
    if (
      item.kind === "signalGap" &&
      out[out.length - 1]?.kind === "signalGap"
    ) {
      continue;
    }
    out.push(item);
  }
  return out;
}

export function buildHistoryTimeline(points: TrackPoint[]): TimelineItem[] {
  if (points.length === 0) return [];

  const stops = detectStopsInSegment(points, 0);
  const items: TimelineItem[] = [];

  let cursor = 0;
  let stopIdx = 0;

  while (stopIdx < stops.length) {
    const stop = stops[stopIdx];
    const stopStartIdx = points.findIndex((p) => p.tst >= stop.arriveTst);
    const stopEndIdx = points.findIndex((p) => p.tst >= stop.leaveTst);

    if (stopStartIdx > cursor) {
      appendSpanWithGaps(
        points,
        cursor,
        stopStartIdx - 1,
        items,
        "t",
      );
    }

    items.push(stop);
    cursor = stopEndIdx >= 0 ? stopEndIdx + 1 : stopStartIdx + stop.pointCount;
    stopIdx++;
  }

  if (cursor < points.length - 1) {
    appendSpanWithGaps(points, cursor, points.length - 1, items, "t");
  }

  if (items.length === 0 && points.length >= 2) {
    appendSpanWithGaps(points, 0, points.length - 1, items, "t");
  }

  return dedupeConsecutiveSignalGaps(items);
}

/** @deprecated use buildHistoryTimeline on a single sorted point list */
export function buildTimelineForSegment(
  points: TrackPoint[],
  segmentIndex: number,
): SegmentTimeline {
  const items = buildHistoryTimeline(points).map((item, i) => {
    if (item.kind === "stop") {
      return { ...item, id: `s-${segmentIndex}-${i}` };
    }
    if (item.kind === "trip") {
      return { ...item, id: `t-${segmentIndex}-${i}` };
    }
    return { ...item, id: `g-${segmentIndex}-${i}` };
  });
  return { segmentIndex, items, points };
}

/** @deprecated use buildHistoryTimeline */
export function buildFullTimeline(segments: TrackPoint[][]): SegmentTimeline[] {
  const flat = segments.flat();
  if (flat.length === 0) return [];
  return [
    {
      segmentIndex: 0,
      items: buildHistoryTimeline(flat),
      points: flat,
    },
  ];
}