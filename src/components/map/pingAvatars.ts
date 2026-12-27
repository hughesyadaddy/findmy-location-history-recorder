import type { RecorderLocation, TripSegment } from "@/types/contracts";

type TripOrTrips = TripSegment | readonly TripSegment[] | null;

function asTrips(t: TripOrTrips): readonly TripSegment[] {
  if (!t) return [];
  return Array.isArray(t) ? t : [t as TripSegment];
}

/**
 * Raw GPS pings must NEVER render as avatar/face bubbles on the map (they
 * clutter the route and bury stop labels). Use subtle breadcrumb dots instead.
 */
export function selectPingAvatarPoints(
  locations: readonly RecorderLocation[],
  selectedTrip: TripOrTrips,
): RecorderLocation[] {
  void locations;
  void selectedTrip;
  return [];
}

/**
 * Recorded fixes for the subtle raw dot (breadcrumb) layer: only shown when
 * the user explicitly opts in via the "GPS pings" toggle while a trip or stop
 * is selected.
 */
export function selectBreadcrumbPoints(
  locations: readonly RecorderLocation[],
  selectedTrip: TripOrTrips,
  showPings = false,
): RecorderLocation[] {
  if (!showPings) return [];
  const trips = asTrips(selectedTrip);
  if (!trips.length) return [];
  return locations.filter((p) =>
    trips.some((t) => p.tst >= t.startTst && p.tst <= t.endTst),
  );
}
