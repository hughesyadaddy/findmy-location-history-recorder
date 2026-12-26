import type {
  RecorderLocation,
  TransportInference,
  TripSegment,
} from "@/types/contracts";
import { minDistanceToSubwayTracksM, type TransitPackIndex } from "./transitPack";
import { trimStationaryEnds } from "./sparseBikeGuard";

/**
 * Final, deliberately simple mode pass (FMT-59).
 *
 * Alex: "super simple — driving or subway", "biking can be removed".
 *   - Walking: kept when the classifier already decided it was a short / slow walk.
 *   - Subway: kept ONLY when the moving dots genuinely follow subway tracks.
 *     Stationary fixes at the ends (waiting / after arrival) are trimmed, and the
 *     first and last moving fixes may be off-track (walking to / from the station),
 *     but the fixes in between must sit on the tracks.
 *   - Driving: everything else that is not walking.
 *   - Cycling is never produced. "bike" (auto or stale server cache) becomes Driving.
 *   - Generic "Transit" / Bus guesses become Driving (they are road trips).
 *   - Train / Flight are left alone (long-distance rail and air travel).
 */
export const FOLLOW_TRACK_M = 250;
export const FOLLOW_TRACK_MIN_RATIO = 0.5;
export const TWO_FIX_NEAR_TRACK_M = 300;

function driving(t: TransportInference, reason: string): TransportInference {
  return {
    ...t,
    mode: "car",
    label: "Driving",
    reason,
    subtype: undefined,
    transit: undefined,
  };
}

/** True when the moving fixes between the trip ends sit on subway tracks. */
export function movingDotsFollowSubwayTracks(
  points: readonly RecorderLocation[],
  pack: TransitPackIndex | null | undefined,
): boolean {
  if (!pack) return true; // No track data: trust the existing matcher.
  const moving = trimStationaryEnds([...points].sort((a, b) => a.tst - b.tst));
  if (moving.length < 2) return false;
  const d = moving.map((p) => minDistanceToSubwayTracksM(p.lat, p.lon, pack));
  if (moving.length === 2) {
    return d.every((x) => x <= TWO_FIX_NEAR_TRACK_M);
  }
  const inner = d.slice(1, -1);
  if (inner.length === 1) return inner[0]! <= FOLLOW_TRACK_M;
  const onTrack = inner.filter((x) => x <= FOLLOW_TRACK_M).length;
  return onTrack >= 2 && onTrack / inner.length >= FOLLOW_TRACK_MIN_RATIO;
}

export function simplifyTripTransport(
  trip: TripSegment,
  points: readonly RecorderLocation[],
  pack?: TransitPackIndex | null,
): TripSegment {
  const t = trip.transport;
  if (!t) return trip;
  if (t.mode === "walk" || t.mode === "train" || t.mode === "plane") return trip;
  if (t.mode === "subway") {
    if (movingDotsFollowSubwayTracks(points, pack)) return trip;
    return {
      ...trip,
      transport: driving(t, "Moving dots are off the subway tracks · road trip"),
    };
  }
  if (t.mode === "bike") {
    return { ...trip, transport: driving(t, "Road trip (cycling is not auto-detected)") };
  }
  if (t.mode === "transit") {
    return { ...trip, transport: driving(t, "Road trip") };
  }
  return trip;
}

export function simplifyTripsTransport(
  trips: TripSegment[],
  locations: readonly RecorderLocation[],
  pack?: TransitPackIndex | null,
): TripSegment[] {
  const sorted = [...locations].sort((a, b) => a.tst - b.tst);
  return trips.map((trip) =>
    simplifyTripTransport(
      trip,
      sorted.filter((p) => p.tst >= trip.startTst && p.tst <= trip.endTst),
      pack,
    ),
  );
}

/** Apply the same simple rules to a server-merged result. */
export function simplifyServerTransport(
  merged: TransportInference,
  local: TransportInference | undefined,
  points: readonly RecorderLocation[],
  pack?: TransitPackIndex | null,
): TransportInference {
  const fake: TripSegment = {
    ...(merged as unknown as TripSegment),
    transport: merged,
  } as TripSegment;
  // If the server says Subway but the local track matcher said Driving, keep Driving
  // unless the dots genuinely follow tracks AND the local result was not a confident road trip.
  if (
    merged.mode === "subway" &&
    local &&
    local.mode === "car" &&
    local.confidence !== "low"
  ) {
    return driving(merged, local.reason || "Road trip");
  }
  const out = simplifyTripTransport({ ...fake, startTst: 0, endTst: 0 } as TripSegment, points, pack);
  return out.transport ?? merged;
}
