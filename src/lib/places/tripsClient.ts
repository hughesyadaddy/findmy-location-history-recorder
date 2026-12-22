import { apiFetch, assertOk } from "@/lib/api/client";
import { isMockEnabled } from "@/lib/config";
import { collectTripPoints } from "@/lib/track/transportMode";
import { isInsideTransitPack, type TransitPackIndex } from "@/lib/track/transitPack";
import type {
  RecorderLocation,
  TransportInference,
  TransportMode,
  TripSegment,
} from "@/types/contracts";

const BATCH_SIZE = 25;
const CLASSIFY_TIMEOUT_MS = 25_000;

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

function shouldEnrichTrip(
  trip: TripSegment,
  locations: readonly RecorderLocation[],
  pack: TransitPackIndex | undefined,
): boolean {
  const t = trip.transport;
  if (!t) return true;
  if (t.source === "geo-server") return false;
  if (
    t.source === "geo-local" &&
    t.confidence === "high" &&
    t.mode === "subway" &&
    (t.transit?.legs?.length ?? 0) > 0
  ) {
    return false;
  }
  if (t.confidence !== "high") return true;
  if (t.mode === "car" || t.mode === "bike" || t.mode === "transit" || t.mode === "walk") {
    return true;
  }
  if (pack && !tripMidpointInsidePack(trip, locations, pack)) return true;
  return false;
}

function serverToTransport(
  existing: TransportInference | undefined,
  raw: ServerClassifyResult,
): TransportInference {
  const mode = (raw.mode ?? existing?.mode ?? "transit") as TransportMode;
  const signals = raw.signals ?? [];
  const mergedTransit = existing?.transit
    ? {
        ...existing.transit,
        signals: [...new Set([...(existing.transit.signals ?? []), ...signals])],
      }
    : raw.transit?.stations?.length
      ? {
          system: "osm-rail" as const,
          legs: [],
          transfers: raw.transit.stations,
          signals,
        }
      : undefined;

  return {
    mode,
    label: raw.label ?? existing?.label ?? mode,
    confidence: raw.confidence ?? existing?.confidence ?? "low",
    avgSpeedKmh: raw.avgSpeedKmh ?? existing?.avgSpeedKmh ?? 0,
    maxSpeedKmh: raw.maxSpeedKmh ?? existing?.maxSpeedKmh ?? 0,
    reason: raw.reason ?? existing?.reason ?? "",
    subtype: existing?.subtype,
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
    if (!raw) continue;
    const merged = serverToTransport(trip.transport, raw);
    memoryCache.set(trip.id, merged);
    out[trip.id] = merged;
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