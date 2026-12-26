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

const STOP_LINK_SLACK_S = 120;

export function adjacentStopsForTrip(
  trip: TripSegment,
  stops: readonly StopSegment[],
): { prev: StopSegment | null; next: StopSegment | null } {
  if (stops.length === 0) {
    return { prev: null, next: null };
  }
  const byId = new Map(stops.map((s) => [s.id, s]));
  if (trip.originStopId) {
    const linked = byId.get(trip.originStopId);
    if (linked) {
      let next: StopSegment | null = null;
      if (trip.destStopId) {
        next = byId.get(trip.destStopId) ?? null;
      }
      if (!next) {
        const sorted = [...stops].sort((a, b) => a.arriveTst - b.arriveTst);
        for (const s of sorted) {
          if (
            s.arriveTst <= trip.endTst + STOP_LINK_SLACK_S &&
            s.leaveTst >= trip.endTst - STOP_LINK_SLACK_S
          ) {
            next = s;
            break;
          }
        }
      }
      return { prev: linked, next };
    }
  }
  const sorted = [...stops].sort((a, b) => a.arriveTst - b.arriveTst);
  let prev: StopSegment | null = null;
  for (const s of sorted) {
    if (
      s.leaveTst <= trip.startTst + STOP_LINK_SLACK_S &&
      trip.startTst - s.leaveTst <= 15 * 60
    ) {
      if (!prev || s.leaveTst > prev.leaveTst) prev = s;
    }
  }
  let next: StopSegment | null = null;
  if (trip.destStopId) {
    next = byId.get(trip.destStopId) ?? null;
  }
  if (!next) {
    for (const s of sorted) {
      if (
        s.arriveTst <= trip.endTst + STOP_LINK_SLACK_S &&
        s.leaveTst >= trip.endTst - STOP_LINK_SLACK_S
      ) {
        next = s;
        break;
      }
    }
  }
  if (!next) {
    for (const s of sorted) {
      if (
        s.arriveTst >= trip.endTst - STOP_LINK_SLACK_S &&
        s.arriveTst <= trip.endTst + 15 * 60
      ) {
        next = s;
        break;
      }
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
  options?: { allowDeparted?: boolean },
): string | null {
  if (prevName && nextName) {
    return `${prevName} → ${nextName}`;
  }
  if (prevName && (options?.allowDeparted ?? true)) return `Departed ${prevName}`;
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
function humanizeGeoSignal(signal: string): string {
  if (signal === "Slow travel on walk/bike path") {
    return "Slow pace near a walking or bike path";
  }
  if (signal === "Bike lane / park path") {
    return "Near a bike lane or path";
  }
  return signal;
}

export function formatGeoEvidenceCue(
  transport: TransportInference,
): string | null {
  const signals = transport.transit?.signals
    ?.filter((s) => !INTERNAL_SIGNAL.test(s))
    .map(humanizeGeoSignal);
  if (signals?.length) {
    return truncateCue(signals[0]!);
  }
  const reason = transport.reason ? humanizeGeoSignal(transport.reason.trim()) : undefined;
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
  const cleaned = station.replace(/^(transfer\s+at|transfer:|at)\s+/i, "").trim();
  if (!cleaned) return null;
  if (cleaned.includes("↔") || cleaned.includes("→")) {
    return `Transfer: ${cleaned}`;
  }
  return `Transfer at ${cleaned}`;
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