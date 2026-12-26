import type {
  RecorderLocation,
  StopSegment,
  TripSegment,
} from "@/types/contracts";
import { haversineMeters } from "@/lib/geo/distance";

const SELECTED_TRIP_DEDUPE_M = 15;
const TRACK_DEDUPE_M = 60;
const STOP_AVATAR_EXCLUSION_M = 45;
const MAX_TRACK_PING_AVATARS = 100;

/**
 * Choose which recorded Find My pings to tag with the person's small face avatar on the map:
 * - When a trip is selected: every recorded ping within that trip's window (deduped only if
 *   identical within 15 m so every real ping placement is visible against the estimated path).
 * - Otherwise (full track view): recorded pings outside stop centroids (> 45 m from stops,
 *   which already display the larger stop avatar) deduplicated at 60 m, capped at 100 markers.
 */
export function selectPingAvatarPoints(
  locations: readonly RecorderLocation[],
  stops: readonly StopSegment[],
  selectedTrip: TripSegment | null,
): RecorderLocation[] {
  if (!locations.length) return [];
  const sorted = [...locations].sort((a, b) => a.tst - b.tst);

  if (selectedTrip) {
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

  const picked: RecorderLocation[] = [];
  for (const p of sorted) {
    const onStop = stops.some(
      (s) => haversineMeters(p.lat, p.lon, s.lat, s.lon) <= STOP_AVATAR_EXCLUSION_M,
    );
    if (onStop) continue;
    const dup = picked.some(
      (q) => haversineMeters(p.lat, p.lon, q.lat, q.lon) < TRACK_DEDUPE_M,
    );
    if (!dup) picked.push(p);
    if (picked.length >= MAX_TRACK_PING_AVATARS) break;
  }
  return picked;
}
