import { haversineMeters } from "@/lib/geo/haversine";
import { MAX_GAP_SECONDS, type TrackPoint } from "@/lib/track/filter";

/** Radius within which points count as the same place for a stop. */
export const STOP_RADIUS_M = 120;

export type TrackLeg = {
  kind: "solid" | "dashed";
  points: TrackPoint[];
};

/** Long silence plus displacement beyond stop radius — not the same place. */
export function isMovedSignalGap(
  prev: TrackPoint,
  next: TrackPoint,
  maxGapSeconds = MAX_GAP_SECONDS,
): boolean {
  if (next.tst - prev.tst <= maxGapSeconds) return false;
  return (
    haversineMeters(prev.lat, prev.lon, next.lat, next.lon) > STOP_RADIUS_M
  );
}

export function buildTrackLegs(
  points: TrackPoint[],
  maxGapSeconds = MAX_GAP_SECONDS,
): TrackLeg[] {
  if (points.length < 2) return [];

  const legs: TrackLeg[] = [];
  let solidRun: TrackPoint[] = [points[0]!];

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const cur = points[i]!;
    if (isMovedSignalGap(prev, cur, maxGapSeconds)) {
      if (solidRun.length >= 2) {
        legs.push({ kind: "solid", points: [...solidRun] });
      }
      legs.push({ kind: "dashed", points: [prev, cur] });
      solidRun = [cur];
    } else {
      solidRun.push(cur);
    }
  }

  if (solidRun.length >= 2) {
    legs.push({ kind: "solid", points: solidRun });
  }

  return legs;
}