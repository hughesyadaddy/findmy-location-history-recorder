import { NYC_WALK_MAX_SPEED_KMH } from "@/lib/track/nycModeRules";
import { apiFetch, assertOk } from "@/lib/api/client";
import { isMockEnabled } from "@/lib/config";
import { collectTripPoints } from "@/lib/track/transportMode";
import { guardSparseBikeServer } from "@/lib/track/sparseBikeGuard";
import { simplifyServerTransport } from "@/lib/track/simpleMode";
import { isInsideTransitPack, type TransitPackIndex } from "@/lib/track/transitPack";
import type {
  RecorderLocation,
  TransportInference,
  TransportMode,
  TripSegment,
} from "@/types/contracts";

const BATCH_SIZE = 25;
const CLASSIFY_TIMEOUT_MS = 25_000;

const SERVER_PROOF_SURFACE_SIGNALS = new Set([
  "Wrong-way on one-way street",
  "Bike lane / park path",
  "Near a bike lane or path",
  "Highway / expressway",
  "Road corridor",
]);

type ServerClassifyResult = {
  mode?: string;
  label?: string;
  confidence?: "high" | "medium" | "low";
  reason?: string;
  avgSpeedKmh?: number;
  maxSpeedKmh?: number;
  signals?: string[];
  source?: string;
  transit?: { stations?: string[] };
  cacheHit?: boolean;
};

type ClassifyResponse = {
  results?: Record<string, ServerClassifyResult>;
};

const memoryCache = new Map<string, TransportInference>();
const inFlightById = new Map<string, Promise<TransportInference | undefined>>();

function tripMidpointInsidePack(
  trip: TripSegment,
  locations: readonly RecorderLocation[],
  pack: TransitPackIndex | undefined,
): boolean {
  if (!pack) return false;
  const points = collectTripPoints(trip, locations);
  if (!points.length) return false;
  const mid = points[Math.floor(points.length / 2)]!;
  return isInsideTransitPack(mid.lat, mid.lon, pack);
}

/** Verified Layer-1 geo-local match that must not be sent for server re-classification. */
export function hasVerifiedGeoLocalTransport(t: TransportInference): boolean {
  if (t.source !== "geo-local") return false;
  if (t.subtype === "citibike" || t.subtype === "bus") return true;
  if (t.mode === "plane") return true;
  const legCount = t.transit?.legs?.length ?? 0;
  if (legCount > 0 && (t.mode === "subway" || t.mode === "train" || t.mode === "transit")) {
    return true;
  }
  return false;
}

export function isDegradedServerClassifyResult(raw: ServerClassifyResult): boolean {
  if (raw.source != null && raw.source !== "geo-server") return true;
  return Boolean(raw.signals?.some((s) => s.startsWith("osm_degraded")));
}

function shouldEnrichTrip(
  trip: TripSegment,
  locations: readonly RecorderLocation[],
  pack: TransitPackIndex | undefined,
): boolean {
  const t = trip.transport;
  if (!t) return true;
  if (hasVerifiedGeoLocalTransport(t)) return false;
  if (t.source === "geo-server") return false;
  if (t.confidence !== "high") return true;
  if (t.mode === "car" || t.mode === "bike" || t.mode === "transit" || t.mode === "walk") {
    return true;
  }
  if (pack && !tripMidpointInsidePack(trip, locations, pack)) return true;
  return false;
}

function serverProvesNonSubway(raw: ServerClassifyResult): boolean {
  if (raw.source !== "geo-server" || raw.confidence !== "high" || raw.mode === "subway") {
    return false;
  }
  return Boolean(
    raw.signals?.some((s) => SERVER_PROOF_SURFACE_SIGNALS.has(s)),
  );
}

function localMotorizedLegRulesOutWalk(existing: TransportInference | undefined): boolean {
  if (!existing || existing.mode === "walk") return false;
  // Gong et al. walk leg max speed is 10 km/h; when local leg analysis already
  // identified a motorized leg above walk speed, do not let server downgrade to walk.
  return existing.maxSpeedKmh > NYC_WALK_MAX_SPEED_KMH;
}

function shouldApplyServerOverLocal(
  existing: TransportInference | undefined,
  raw: ServerClassifyResult,
): boolean {
  if (isDegradedServerClassifyResult(raw)) return false;
  if (
    raw.mode === "walk" &&
    localMotorizedLegRulesOutWalk(existing)
  ) {
    return false;
  }
  const verifiedMta =
    existing?.source === "geo-local" &&
    existing.mode === "subway" &&
    (existing.transit?.legs?.length ?? 0) > 0;
  if (!verifiedMta) return true;
  if (raw.mode === "subway") return true;
  return serverProvesNonSubway(raw);
}

function serverToTransport(
  existing: TransportInference | undefined,
  raw: ServerClassifyResult,
): TransportInference | undefined {
  if (!shouldApplyServerOverLocal(existing, raw)) return undefined;

  let mode = (raw.mode ?? existing?.mode ?? "transit") as TransportMode;
  const signals = raw.signals ?? [];

  if (
    existing?.source === "geo-local" &&
    existing.mode === "subway" &&
    (existing.transit?.legs?.length ?? 0) > 0 &&
    mode !== "subway" &&
    !serverProvesNonSubway(raw)
  ) {
    mode = "subway";
  }

  const isRailMode = mode === "subway" || mode === "train" || mode === "transit";
  let mergedTransit = existing?.transit;
  if (!isRailMode) {
    mergedTransit = undefined;
  } else if (existing?.transit) {
    mergedTransit = {
      ...existing.transit,
      signals: [...new Set([...(existing.transit.signals ?? []), ...signals])],
    };
  } else if (raw.transit?.stations?.length) {
    mergedTransit = {
      system: "osm-rail" as const,
      legs: [],
      transfers: raw.transit.stations,
      signals,
    };
  }

  return {
    mode,
    label: raw.label ?? existing?.label ?? mode,
    confidence: raw.confidence ?? existing?.confidence ?? "low",
    avgSpeedKmh: raw.avgSpeedKmh ?? existing?.avgSpeedKmh ?? 0,
    maxSpeedKmh: raw.maxSpeedKmh ?? existing?.maxSpeedKmh ?? 0,
    reason: raw.reason ?? existing?.reason ?? "",
    subtype: isRailMode ? existing?.subtype : mode === "bike" ? existing?.subtype : undefined,
    transit: mergedTransit,
    source: "geo-server",
  };
}

function pointsPayload(
  trip: TripSegment,
  locations: readonly RecorderLocation[],
): Array<{ lat: number; lon: number; tst: number; acc?: number }> {
  return collectTripPoints(trip, locations).map((p) => ({
    lat: p.lat,
    lon: p.lon,
    tst: p.tst,
    ...(p.acc != null ? { acc: p.acc } : {}),
  }));
}

async function classifyBatch(
  batch: TripSegment[],
  locations: readonly RecorderLocation[],
  pack: TransitPackIndex | undefined,
): Promise<Record<string, TransportInference>> {
  const body = {
    trips: batch.map((trip) => ({
      id: trip.id,
      points: pointsPayload(trip, locations),
      distanceM: trip.distanceM,
      durationS: trip.durationS ?? trip.endTst - trip.startTst,
      localMode: trip.transport?.mode,
      localConfidence: trip.transport?.confidence,
      inNycPack: tripMidpointInsidePack(trip, locations, pack),
    })),
  };

  const res = await apiFetch("/places-api/v1/trips/classify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(CLASSIFY_TIMEOUT_MS),
  });
  await assertOk(res, "trips classify");
  const data = (await res.json()) as ClassifyResponse;
  const out: Record<string, TransportInference> = {};
  for (const trip of batch) {
    const raw = data.results?.[trip.id];
    if (!raw || isDegradedServerClassifyResult(raw)) continue;
    const merged = serverToTransport(trip.transport, raw);
    if (!merged) continue;
    // Sparse-jump trips cannot support a server "Cycling" label.
    const guarded = guardSparseBikeServer(
      merged,
      trip.transport,
      collectTripPoints(trip, locations),
      pack,
    );
    const finalTransport = simplifyServerTransport(
      guarded ?? merged,
      trip.transport,
      collectTripPoints(trip, locations),
      pack,
    );
    memoryCache.set(trip.id, finalTransport);
    out[trip.id] = finalTransport;
  }
  return out;
}

export type ClassifyTripsOptions = {
  transitPack?: TransitPackIndex | null;
};

/**
 * Layer-2 server enrichment for ambiguous surface trips. Fails silently (returns `{}`).
 */
export async function classifyTripsWithServer(
  trips: readonly TripSegment[],
  locations: readonly RecorderLocation[],
  options?: ClassifyTripsOptions,
): Promise<Record<string, TransportInference>> {
  if (isMockEnabled() || !trips.length) return {};

  const pack = options?.transitPack ?? undefined;
  const candidates = trips.filter((t) => shouldEnrichTrip(t, locations, pack));
  if (!candidates.length) return {};

  const deduped: TripSegment[] = candidates.filter((t) => !memoryCache.has(t.id));

  const cachedOut: Record<string, TransportInference> = {};
  for (const trip of candidates) {
    const hit = memoryCache.get(trip.id);
    if (hit) cachedOut[trip.id] = hit;
  }

  if (!deduped.length) return cachedOut;

  try {
    const merged: Record<string, TransportInference> = { ...cachedOut };
    for (let i = 0; i < deduped.length; i += BATCH_SIZE) {
      const slice = deduped.slice(i, i + BATCH_SIZE);
      const needFetch = slice.filter((t) => !inFlightById.has(t.id));
      if (!needFetch.length) {
        for (const t of slice) {
          const pending = inFlightById.get(t.id);
          if (pending) {
            const resolved = await pending;
            if (resolved) merged[t.id] = resolved;
          }
        }
        continue;
      }
      const batchPromise = classifyBatch(needFetch, locations, pack);
      for (const t of needFetch) {
        inFlightById.set(
          t.id,
          batchPromise
            .then((r) => r[t.id])
            .catch(() => undefined)
            .finally(() => {
              inFlightById.delete(t.id);
            }),
        );
      }
      Object.assign(merged, await batchPromise);
    }
    return merged;
  } catch {
    return cachedOut;
  }
}

/** @internal test helper */
export function __resetTripsClientCacheForTests(): void {
  memoryCache.clear();
  inFlightById.clear();
}

/** @internal test helper */
export function __shouldEnrichTripForTests(
  trip: TripSegment,
  locations: readonly RecorderLocation[],
  pack: TransitPackIndex | undefined,
): boolean {
  return shouldEnrichTrip(trip, locations, pack);
}