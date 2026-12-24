import { apiFetch, apiFetchJson, assertOk } from "@/lib/api/client";
import { isMockEnabled } from "@/lib/config";
import {
  mockDeletePlaceOverride,
  mockFetchPersonAnchors,
  mockFetchPlacesHealth,
  mockResolveStopPlaces,
  mockSavePlaceOverride,
} from "@/lib/mock/provider";
import type {
  PersonAnchors,
  PlaceCategory,
  PlaceOverride,
  PlaceOverrideRequest,
  StopPlaceResult,
} from "@/types/contracts";

export type { StopPlaceResult } from "@/types/contracts";

export type StopPlaceInput = {
  lat: number;
  lon: number;
  arriveTst: number;
  leaveTst?: number;
};

export const PLACE_CATEGORY_LABELS: Record<PlaceCategory, string> = {
  home: "Home",
  work: "Work",
  gym: "Gym",
  church: "Church",
  grocery: "Grocery",
  restaurant: "Restaurant",
  cafe: "Cafe",
  bar: "Bar",
  school: "School",
  hospital: "Medical",
  park: "Park",
  shopping: "Shopping",
  hotel: "Hotel",
  transit: "Transit",
  gas: "Gas",
  office: "Office",
  residential: "Residential",
  place: "Place",
};

export function categoryLabelFor(category: PlaceCategory): string {
  return PLACE_CATEGORY_LABELS[category] ?? category;
}

export function buildStopPlaceKey(stop: StopPlaceInput): string {
  return `${stop.lat.toFixed(4)},${stop.lon.toFixed(4)}:${stop.arriveTst}`;
}

const R_EARTH_M = 6_371_000;

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

const RESOLVE_BATCH = 500;
const PLACES_TIMEOUT_MS = 10_000;

const memoryCache = new Map<string, StopPlaceResult>();

function userCacheKey(user: string, stop: StopPlaceInput): string {
  return `${user}\x01${buildStopPlaceKey(stop)}`;
}

type ResolveResponse = {
  results: Record<string, StopPlaceResult>;
};

type SaveOverrideResponse = {
  ok: boolean;
  override: PlaceOverride;
};

type HealthResponse = {
  ok: boolean;
  version?: string;
};

export function placeFromOverride(override: PlaceOverride): StopPlaceResult {
  return {
    name: override.name,
    category: override.category,
    categoryLabel: override.categoryLabel,
    address: null,
    nearby: [],
    source: "override",
    confidence: "high",
    overrideId: override.id,
  };
}

async function fetchResolveBatch(
  user: string,
  stops: readonly StopPlaceInput[],
): Promise<Record<string, StopPlaceResult>> {
  const payload = {
    user,
    stops: stops.map((stop) => ({
      key: buildStopPlaceKey(stop),
      lat: stop.lat,
      lon: stop.lon,
      arriveTst: stop.arriveTst,
      leaveTst: stop.leaveTst ?? stop.arriveTst + 3600,
    })),
  };

  const res = await apiFetch("/places-api/v1/resolve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
  });
  await assertOk(res, "places resolve");
  const data = (await res.json()) as ResolveResponse;
  return data.results ?? {};
}

/** Batch resolve stop labels (up to 500 stops per request). */
export async function resolveStopPlaces(
  user: string,
  stops: readonly StopPlaceInput[],
): Promise<Record<string, StopPlaceResult>> {
  if (!stops.length) return {};

  const uncached: StopPlaceInput[] = [];
  const out: Record<string, StopPlaceResult> = {};

  for (const stop of stops) {
    const key = buildStopPlaceKey(stop);
    const hit = memoryCache.get(userCacheKey(user, stop));
    if (hit) out[key] = hit;
    else uncached.push(stop);
  }

  if (!uncached.length) return out;

  try {
    for (let i = 0; i < uncached.length; i += RESOLVE_BATCH) {
      const chunk = uncached.slice(i, i + RESOLVE_BATCH);
      const fresh = isMockEnabled()
        ? mockResolveStopPlaces(user, chunk)
        : await fetchResolveBatch(user, chunk);
      for (const stop of chunk) {
        const key = buildStopPlaceKey(stop);
        const place = fresh[key];
        if (place) {
          memoryCache.set(userCacheKey(user, stop), place);
          out[key] = place;
        }
      }
    }
  } catch {
    return out;
  }

  return out;
}

export async function savePlaceOverride(
  req: PlaceOverrideRequest,
): Promise<PlaceOverride> {
  if (isMockEnabled()) {
    const override = mockSavePlaceOverride(req);
    invalidateCacheNearAllUsers(req.lat, req.lon);
    return override;
  }

  const res = await apiFetch("/places-api/v1/overrides", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
    signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
  });
  await assertOk(res, "save override");
  const data = (await res.json()) as SaveOverrideResponse;
  // Names are global, so drop cached labels near this place for every person.
  invalidateCacheNearAllUsers(req.lat, req.lon);
  return data.override;
}

export async function deletePlaceOverride(id: number): Promise<void> {
  if (isMockEnabled()) {
    mockDeletePlaceOverride(id);
    return;
  }

  const res = await apiFetch(`/places-api/v1/overrides/${id}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
  });
  await assertOk(res, "delete override");
  // The deleted override's location is unknown here; names are global, so clear everything.
  memoryCache.clear();
}

export async function fetchPersonAnchors(user: string): Promise<PersonAnchors> {
  if (isMockEnabled()) {
    return mockFetchPersonAnchors(user);
  }
  return apiFetchJson<PersonAnchors>(
    `/places-api/v1/people/${encodeURIComponent(user)}/anchors`,
  );
}

export async function fetchPlacesHealth(): Promise<HealthResponse> {
  if (isMockEnabled()) {
    return mockFetchPlacesHealth();
  }
  return apiFetchJson<HealthResponse>("/places-api/v1/health");
}

/** Largest vicinity a global name can match (server clamps to 150 m). */
export const GLOBAL_NAME_MAX_RADIUS_M = 150;

/** Drop cached labels near a point for every person (place names are global). */
function invalidateCacheNearAllUsers(lat: number, lon: number, radiusM = GLOBAL_NAME_MAX_RADIUS_M): void {
  for (const key of memoryCache.keys()) {
    const sep = key.indexOf("\x01");
    if (sep < 0) continue;
    const pos = parseLatLonFromStopKey(key.slice(sep + 1));
    if (!pos) continue;
    if (haversineMeters(lat, lon, pos.lat, pos.lon) <= radiusM) {
      memoryCache.delete(key);
    }
  }
}

function parseLatLonFromStopKey(stopKey: string): {
  lat: number;
  lon: number;
} | null {
  const [coords] = stopKey.split(":");
  if (!coords) return null;
  const [latRaw, lonRaw] = coords.split(",");
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

/** Patch in-memory cache for stops within override radius (mock + UI helpers). */
export function patchCachedStopsWithinRadius(
  user: string,
  lat: number,
  lon: number,
  place: StopPlaceResult,
  stops: readonly StopPlaceInput[],
  radiusM = 60,
): Record<string, StopPlaceResult> {
  const updates: Record<string, StopPlaceResult> = {};
  for (const stop of stops) {
    if (haversineMeters(lat, lon, stop.lat, stop.lon) > radiusM) continue;
    const stopKey = buildStopPlaceKey(stop);
    memoryCache.set(userCacheKey(user, stop), place);
    updates[stopKey] = place;
  }
  return updates;
}

/** @internal test helper */
export function clearStopPlacesCache(): void {
  memoryCache.clear();
}