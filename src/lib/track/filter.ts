import type { RecorderLocation } from "@/lib/api/types";
import { buildTrackLegs, type TrackLeg } from "@/lib/track/gaps";

export const MAX_ACCURACY_M = 100;
export const MAX_GAP_SECONDS = 30 * 60;

export interface TrackPoint {
  tst: number;
  lat: number;
  lon: number;
  acc?: number;
  addr?: string;
  locality?: string;
  cc?: string;
  batt?: number;
}

export function locationToTrackPoint(loc: RecorderLocation): TrackPoint {
  return {
    tst: loc.tst,
    lat: loc.lat,
    lon: loc.lon,
    acc: loc.acc,
    addr: loc.addr,
    locality: loc.locality,
    cc: loc.cc,
    batt: loc.batt,
  };
}

/** Drops fixes worse than maxAccuracyM (missing acc is kept). */
export function filterByAccuracy(
  points: TrackPoint[],
  maxAccuracyM = MAX_ACCURACY_M,
): TrackPoint[] {
  return points.filter((p) => p.acc === undefined || p.acc <= maxAccuracyM);
}

/**
 * Split chronologically sorted points into segments separated by gaps longer than maxGapSeconds.
 * @deprecated Prefer a single point list plus {@link buildTrackLegs} for map/timeline.
 */
export function splitByTimeGaps(
  points: TrackPoint[],
  maxGapSeconds = MAX_GAP_SECONDS,
): TrackPoint[][] {
  if (points.length === 0) return [];
  const segments: TrackPoint[][] = [[points[0]]];
  for (let i = 1; i < points.length; i++) {
    const gap = points[i].tst - points[i - 1].tst;
    if (gap > maxGapSeconds) {
      segments.push([points[i]]);
    } else {
      segments[segments.length - 1].push(points[i]);
    }
  }
  return segments;
}

export type PreparedTrack = {
  points: TrackPoint[];
  legs: TrackLeg[];
  filteredCount: number;
};

export function prepareTrackPoints(
  locations: RecorderLocation[],
  options?: { maxAccuracyM?: number; maxGapSeconds?: number },
): PreparedTrack {
  const sorted = [...locations].sort((a, b) => a.tst - b.tst);
  const raw = sorted.map(locationToTrackPoint);
  const accurate = filterByAccuracy(raw, options?.maxAccuracyM);
  const filteredCount = raw.length - accurate.length;
  const legs = buildTrackLegs(accurate, options?.maxGapSeconds);
  return { points: accurate, legs, filteredCount };
}