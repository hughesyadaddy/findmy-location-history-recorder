import type { StopPlaceResult, StopSegment, TransportMode, TripSegment } from "@/types/contracts";

/** Accent colors tuned for light + dark (Sea Trials palette). */
export const TRAVEL_MODE_ACCENT: Record<TransportMode, string> = {
  car: "var(--c2-sky)",
  subway: "#6366f1",
  train: "var(--c2-petrol)",
  plane: "#06b6d4",
  walk: "var(--c2-green)",
  bike: "#14b8a6",
  transit: "#64748b",
};

export function adjacentStopsForTrip(
  trip: TripSegment,
  stops: readonly StopSegment[],
): { prev: StopSegment | null; next: StopSegment | null } {
  if (stops.length === 0) {
    return { prev: null, next: null };
  }
  const sorted = [...stops].sort((a, b) => a.arriveTst - b.arriveTst);
  let prev: StopSegment | null = null;
  for (const s of sorted) {
    if (s.leaveTst <= trip.startTst + 120) {
      if (!prev || s.leaveTst > prev.leaveTst) prev = s;
    }
  }
  let next: StopSegment | null = null;
  for (const s of sorted) {
    if (s.arriveTst >= trip.endTst - 120) {
      next = s;
      break;
    }
  }
  return { prev, next };
}

export function resolveStopDisplayName(
  stop: StopSegment,
  stopPlaces: Readonly<Record<string, StopPlaceResult | undefined>>,
): string {
  const fromPlace = stopPlaces[stop.id]?.name?.trim();
  if (fromPlace) return fromPlace;
  const label = stop.placeLabel?.trim();
  if (label) return label;
  return "Unknown place";
}

export function formatTravelRouteLabel(
  prevName: string | null,
  nextName: string | null,
): string | null {
  if (prevName && nextName) {
    return `${prevName} → ${nextName}`;
  }
  if (prevName) return `Departed ${prevName}`;
  if (nextName) return `To ${nextName}`;
  return null;
}

export function tripDurationSeconds(trip: TripSegment): number {
  return Math.max(0, trip.durationS ?? trip.endTst - trip.startTst);
}