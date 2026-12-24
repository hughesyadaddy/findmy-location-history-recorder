import type {
  GapSegment,
  RecorderLocation,
  TransportInference,
  TripSegment,
} from "@/types/contracts";
import { haversineMeters } from "@/lib/geo/distance";
import { matchSubwayTrip } from "./subwayMatcher";
import {
  minDistanceToSubwayTracksM,
  type TransitPackIndex,
} from "./transitPack";

/**
 * Narrow guard against false "Cycling" labels on sparsely sampled trips
 * (Find My fixes arrive about every 5 minutes).
 *
 * Bike needs sustained bike-speed movement sampled at the normal cadence.
 * A bike label is treated as unsupported when the moving part of the trip is
 * built from long jumps:
 *   - any single jump of SPARSE_JUMP_M (1.5 km) or more between consecutive
 *     moving fixes (at ~5 min spacing that is >= 18 km/h straight-line, and a
 *     jump that long hides whatever happened in between, e.g. a river
 *     crossing by subway or car), or
 *   - a gap of SPARSE_GAP_S (12 min) or more between consecutive fixes while
 *     moving, or
 *   - any moving segment faster than BIKE_MAX_SEGMENT_KMH (35 km/h).
 * Citi Bike dock-to-dock matches are left alone.
 *
 * Independently of sparsity, a bike label is replaced by Subway when the
 * existing subway matcher verifies a line on the moving fixes: fixes on the
 * track between stations are a train ride, not a bike ride.
 *
 * Unsupported bike labels become:
 *   - Subway, when the existing subway matcher verifies a line on the moving
 *     fixes, with stationary fixes at the start/end of the trip trimmed first
 *     (fixes recorded after arrival otherwise drag the average speed under the
 *     matcher's minimum). Marked source "geo-local" so the server cannot
 *     turn it back into Cycling.
 *   - otherwise the local non-bike mode when the local classifier had one,
 *     otherwise "Transit" (shown as a generic transit trip).
 */
export const SPARSE_JUMP_M = 1500;
export const SPARSE_GAP_S = 12 * 60;
export const BIKE_MAX_SEGMENT_KMH = 35;
const STATIONARY_STEP_M = 80;
const ON_TRACK_M = 60;

function dist(a: RecorderLocation, b: RecorderLocation): number {
  return haversineMeters(a.lat, a.lon, b.lat, b.lon);
}

/** Drop leading/trailing fixes that did not move (< 80 m steps). */
export function trimStationaryEnds(
  points: readonly RecorderLocation[],
): RecorderLocation[] {
  let i0 = 0;
  let i1 = points.length - 1;
  while (i1 - i0 > 1 && dist(points[i1]!, points[i1 - 1]!) < STATIONARY_STEP_M) i1--;
  while (i1 - i0 > 1 && dist(points[i0]!, points[i0 + 1]!) < STATIONARY_STEP_M) i0++;
  return points.slice(i0, i1 + 1);
}

export interface SparseEvidence {
  sparse: boolean;
  maxJumpM: number;
  maxGapS: number;
  maxSegKmh: number;
  onSubwayTracks: boolean;
}

export function sparseBikeEvidence(
  points: readonly RecorderLocation[],
  pack?: TransitPackIndex | null,
): SparseEvidence {
  const moving = trimStationaryEnds(points);
  let maxJumpM = 0;
  let maxGapS = 0;
  let maxSegKmh = 0;
  for (let i = 1; i < moving.length; i++) {
    const a = moving[i - 1]!;
    const b = moving[i]!;
    const d = dist(a, b);
    const dt = b.tst - a.tst;
    maxJumpM = Math.max(maxJumpM, d);
    maxGapS = Math.max(maxGapS, dt);
    if (dt > 0 && d > STATIONARY_STEP_M) {
      maxSegKmh = Math.max(maxSegKmh, d / 1000 / (dt / 3600));
    }
  }
  const onSubwayTracks =
    !!pack &&
    moving.length >= 2 &&
    moving.filter((p) => minDistanceToSubwayTracksM(p.lat, p.lon, pack) <= ON_TRACK_M)
      .length /
      moving.length >=
      0.75;
  const sparse =
    maxJumpM >= SPARSE_JUMP_M ||
    maxGapS >= SPARSE_GAP_S ||
    maxSegKmh > BIKE_MAX_SEGMENT_KMH;
  return { sparse, maxJumpM, maxGapS, maxSegKmh, onSubwayTracks };
}

function isCitibike(t: TransportInference | undefined): boolean {
  return t?.subtype === "citibike";
}

function relabel(
  t: TransportInference,
  mode: TransportInference["mode"],
  label: string,
  reason: string,
): TransportInference {
  return { ...t, mode, label, reason, confidence: "low", subtype: undefined, transit: undefined };
}

export function subwayFromTrimmedMatch(
  base: TransportInference,
  points: readonly RecorderLocation[],
  gaps: GapSegment[],
  pack: TransitPackIndex,
): TransportInference | null {
  const moving = trimStationaryEnds(points);
  const m = matchSubwayTrip(pack, { points: moving, gaps });
  if (!m) return null;
  const lines = m.transit?.legs.flatMap((l) => l.lines) ?? [];
  return {
    ...base,
    ...m,
    source: "geo-local",
    label: "Subway",
    reason:
      lines.length > 0
        ? `NYC Subway · ${[...new Set(lines)].join("/")}`
        : "NYC Subway (geo-local)",
  };
}

/** Apply the guard to a locally classified trip. */
export function guardSparseBikeLocal(
  trip: TripSegment,
  points: readonly RecorderLocation[],
  gaps: GapSegment[],
  pack?: TransitPackIndex | null,
): TripSegment {
  const t = trip.transport;
  if (!t || t.mode !== "bike" || isCitibike(t)) return trip;
  const ev = sparseBikeEvidence(points, pack);
  if (pack) {
    const subway = subwayFromTrimmedMatch(t, points, gaps, pack);
    if (subway) return { ...trip, transport: subway };
  }
  if (!ev.sparse) return trip;
  if (ev.maxSegKmh >= 40 && !ev.onSubwayTracks) {
    return { ...trip, transport: relabel(t, "car", "Driving", "Sparse fixes with road speeds") };
  }
  return {
    ...trip,
    transport: relabel(
      t,
      "transit",
      "Transit",
      ev.onSubwayTracks
        ? "Sparse fixes along subway tracks"
        : "Sparse fixes · mixed movement",
    ),
  };
}

/**
 * Server merge guard: a server "bike" result on a sparse trip is not applied.
 * Returns the replacement transport, or undefined to keep the current one.
 */
export function guardSparseBikeServer(
  current: TransportInference | undefined,
  local: TransportInference | undefined,
  points: readonly RecorderLocation[],
  pack?: TransitPackIndex | null,
): TransportInference | undefined {
  if (!current || current.mode !== "bike" || isCitibike(current) || isCitibike(local)) {
    return undefined;
  }
  const ev = sparseBikeEvidence(points, pack);
  if (pack) {
    const subway = subwayFromTrimmedMatch(current, points, [], pack);
    if (subway) return subway;
  }
  if (!ev.sparse) return undefined;
  if (local && local.mode !== "bike") return local;
  if (ev.maxSegKmh >= 40 && !ev.onSubwayTracks) {
    return relabel(current, "car", "Driving", "Sparse fixes with road speeds");
  }
  return relabel(
    current,
    "transit",
    "Transit",
    ev.onSubwayTracks ? "Sparse fixes along subway tracks" : "Sparse fixes · mixed movement",
  );
}
