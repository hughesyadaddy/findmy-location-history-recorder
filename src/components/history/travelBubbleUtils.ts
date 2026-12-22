import { formatTripSpeedMph } from "@/lib/track/transportMode";
import type {
  StopPlaceResult,
  StopSegment,
  SubwayLeg,
  TransitDetails,
  TransportInference,
  TransportMode,
  TripSegment,
} from "@/types/contracts";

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

const INTERNAL_SIGNAL = /^(shared-trunk:|one-transfer|osm_degraded|local_fallback|ai_tiebreak)/;

function truncateCue(text: string, max = 38): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

/** User-facing geographic / OSM evidence for the travel card (mobile-safe length). */
export function formatGeoEvidenceCue(
  transport: TransportInference,
): string | null {
  const signals = transport.transit?.signals?.filter(
    (s) => !INTERNAL_SIGNAL.test(s),
  );
  if (signals?.length) {
    return truncateCue(signals[0]!);
  }
  const reason = transport.reason?.trim();
  if (reason && reason !== transport.label) {
    return truncateCue(reason);
  }
  if (transport.avgSpeedKmh > 0 && transport.mode !== "walk") {
    return `${formatTripSpeedMph(transport.avgSpeedKmh)} avg`;
  }
  return null;
}

export function formatTransferStationCaption(
  transit: TransitDetails,
): string | null {
  const station = transit.transfers?.[0]?.trim();
  if (!station) return null;
  if (/^at\s/i.test(station)) return station;
  return `at ${station}`;
}

export function formatSubwayStationRouteCaption(
  legs: readonly SubwayLeg[],
): string | null {
  if (!legs.length) return null;
  if (legs.length === 1) {
    const leg = legs[0]!;
    return `${leg.fromStation} → ${leg.toStation}`;
  }
  const first = legs[0]!;
  const last = legs.at(-1)!;
  return `${first.fromStation} → ${last.toStation}`;
}

export function isCitibikeTrip(transport: TransportInference | undefined): boolean {
  return transport?.subtype === "citibike";
}