import type { RecorderLocation, TripSegment } from "@/types/contracts";
import { haversineMeters } from "@/lib/geo/distance";

const SELECTED_TRIP_DEDUPE_M = 15;

/**
 * Recorded Find My pings to tag with the person's small face avatar on the map.
 * Only shown while a trip is selected (so the route can be vetted against the real
 * pings); with no trip selected the history map stays clean.
 */
export function selectPingAvatarPoints(
  locations: readonly RecorderLocation[],
  selectedTrip: TripSegment | null,
): RecorderLocation[] {
  if (!selectedTrip || !locations.length) return [];
  const sorted = [...locations].sort((a, b) => a.tst - b.tst);
  const inTrip = sorted.filter(
    (p) => p.tst >= selectedTrip.startTst && p.tst <= selectedTrip.endTst,
  );
  const picked: RecorderLocation[] = [];
  for (const p of inTrip) {
    const dup = picked.some(
      (q) => haversineMeters(p.lat, p.lon, q.lat, q.lon) < SELECTED_TRIP_DEDUPE_M,
    );
    if (!dup) picked.push(p);
  }
  return picked;
}

/**
 * Recorded fixes for the raw dot (breadcrumb) layer: only the selected trip's
 * fixes, and none at all when no trip is selected.
 */
export function selectBreadcrumbPoints(
  locations: readonly RecorderLocation[],
  selectedTrip: TripSegment | null,
): RecorderLocation[] {
  if (!selectedTrip) return [];
  return locations.filter(
    (p) => p.tst >= selectedTrip.startTst && p.tst <= selectedTrip.endTst,
  );
}
