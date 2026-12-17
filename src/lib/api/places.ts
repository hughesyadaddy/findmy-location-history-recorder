import { haversineMeters } from "@/lib/geo/haversine";
import { apiUrl, isMockEnabled } from "@/lib/config";

export type PlaceCategory =
  | "home"
  | "work"
  | "gym"
  | "church"
  | "grocery"
  | "restaurant"
  | "cafe"
  | "bar"
  | "school"
  | "hospital"
  | "park"
  | "shopping"
  | "hotel"
  | "transit"
  | "gas"
  | "office"
  | "residential"
  | "place";

export const PLACE_CATEGORIES: ReadonlyArray<{
  value: PlaceCategory;
  label: string;
}> = [
  { value: "home", label: "Home" },
  { value: "work", label: "Work" },
  { value: "gym", label: "Gym" },
  { value: "church", label: "Church" },
  { value: "grocery", label: "Grocery" },
  { value: "restaurant", label: "Restaurant" },
  { value: "cafe", label: "Cafe" },
  { value: "bar", label: "Bar" },
  { value: "school", label: "School" },
  { value: "hospital", label: "Medical" },
  { value: "park", label: "Park" },
  { value: "shopping", label: "Shopping" },
  { value: "hotel", label: "Hotel" },
  { value: "transit", label: "Transit" },
  { value: "gas", label: "Gas" },
  { value: "office", label: "Office" },
  { value: "residential", label: "Residential" },
  { value: "place", label: "Place" },
] as const;

export type PlaceConfidence = "high" | "medium" | "low";
export type PlaceSource =
  | "override"
  | "inferred"
  | "cache"
  | "google"
  | "fallback";

export type NearbyPlace = {
  name: string;
  category: PlaceCategory;
  categoryLabel: string;
  distanceM: number;
};

/** Resolved place for a stop (API + UI). */
export type StopPlaceResult = {
  name: string | null;
  category: PlaceCategory;
  categoryLabel: string;
  address: string | null;
  nearby: NearbyPlace[];
  source: PlaceSource;
  confidence: PlaceConfidence;
  overrideId?: number | null;
};

export type ResolvedStopPlace = StopPlaceResult;

export type StopPlaceInput = {
  lat: number;
  lon: number;
  arriveTst: number;
  leaveTst: number;
};

export type PlaceOverrideScope = "person";

export type PlaceOverride = {
  id: number;
  user: string;
  lat: number;
  lon: number;
  radiusM: number;
  name: string;
  category: PlaceCategory;
  categoryLabel: string;
  scope: PlaceOverrideScope;
};

export type SavePlaceOverrideInput = {
  user: string;
  lat: number;
  lon: number;
  name: string;
  category: PlaceCategory;
  scope: PlaceOverrideScope;
};

export const OVERRIDE_RADIUS_M = 60;

export function categoryLabelFor(category: PlaceCategory): string {
  return (
    PLACE_CATEGORIES.find((c) => c.value === category)?.label ??
    category
  );
}

export function buildStopPlaceKey(stop: StopPlaceInput): string {
  return `${stop.lat.toFixed(4)},${stop.lon.toFixed(4)}:${stop.arriveTst}`;
}

export function parseLatLonFromStopKey(stopKey: string): {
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

type ResolveResponse = {
  results: Record<string, StopPlaceResult>;
};

type SaveOverrideResponse = {
  ok: boolean;
  override: PlaceOverride;
};

const memoryCache = new Map<string, StopPlaceResult>();
const PLACES_TIMEOUT_MS = 10_000;

let mockOverrideSeq = 1;
const mockOverrides: PlaceOverride[] = [];

const DENSE_BUILDING_NEARBY: NearbyPlace[] = [
  {
    name: "Pure Eats",
    category: "restaurant",
    categoryLabel: "Restaurant",
    distanceM: 18,
  },
  {
    name: "Vibe Fitness BQE",
    category: "gym",
    categoryLabel: "Gym",
    distanceM: 24,
  },
];

const MOCK_PLACES: Omit<StopPlaceResult, "nearby">[] = [
  {
    name: "Home",
    category: "home",
    categoryLabel: "Home",
    address: "1420 Pine St, Seattle",
    source: "inferred",
    confidence: "high",
  },
  {
    name: "Acme Corp",
    category: "work",
    categoryLabel: "Work",
    address: "400 Terry Ave N, Seattle",
    source: "inferred",
    confidence: "high",
  },
  {
    name: "Pure Eats",
    category: "restaurant",
    categoryLabel: "Restaurant",
    address: "120 Atlantic Ave, Brooklyn",
    source: "google",
    confidence: "medium",
  },
  {
    name: "St. James Cathedral",
    category: "church",
    categoryLabel: "Church",
    address: "804 9th Ave, Seattle",
    source: "google",
    confidence: "medium",
  },
  {
    name: "Trader Joe's",
    category: "grocery",
    categoryLabel: "Grocery",
    address: "1411 Broadway, Seattle",
    source: "google",
    confidence: "high",
  },
  {
    name: "Fulcrum Café",
    category: "cafe",
    categoryLabel: "Cafe",
    address: "590 Beacon Ave S, Seattle",
    source: "google",
    confidence: "medium",
  },
  {
    name: null,
    category: "residential",
    categoryLabel: "Residential",
    address: "221B Baker Ln, Seattle",
    source: "fallback",
    confidence: "low",
  },
  {
    name: null,
    category: "place",
    categoryLabel: "Place",
    address: null,
    source: "fallback",
    confidence: "low",
  },
];

function userCacheKey(user: string, stop: StopPlaceInput): string {
  return `${user}\x01${buildStopPlaceKey(stop)}`;
}

function findMockOverride(
  user: string,
  lat: number,
  lon: number,
): PlaceOverride | undefined {
  return mockOverrides.find(
    (o) =>
      o.user === user &&
      haversineMeters(o.lat, o.lon, lat, lon) <= o.radiusM,
  );
}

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

function mockPlaceForKey(key: string): StopPlaceResult {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  const base = MOCK_PLACES[hash % MOCK_PLACES.length]!;
  if (base.name === "Pure Eats") {
    return {
      ...base,
      nearby: [...DENSE_BUILDING_NEARBY],
    };
  }
  if (base.name && hash % 5 === 0) {
    return {
      ...base,
      name: null,
      nearby: [
        {
          name: "Neighboring " + base.categoryLabel,
          category: base.category,
          categoryLabel: base.categoryLabel,
          distanceM: 42,
        },
      ],
    };
  }
  return { ...base, nearby: [] };
}

function enrichMockNearby(place: StopPlaceResult): StopPlaceResult {
  if (place.source === "override" || place.nearby.length >= 2) return place;
  return { ...place, nearby: [...DENSE_BUILDING_NEARBY] };
}

function resolveOneStop(user: string, stop: StopPlaceInput): StopPlaceResult {
  const override = findMockOverride(user, stop.lat, stop.lon);
  if (override) return placeFromOverride(override);
  const key = buildStopPlaceKey(stop);
  return enrichMockNearby(mockPlaceForKey(key));
}

function mockResolve(
  user: string,
  stops: readonly StopPlaceInput[],
): Record<string, StopPlaceResult> {
  const results: Record<string, StopPlaceResult> = {};
  for (const stop of stops) {
    const key = buildStopPlaceKey(stop);
    const cached = memoryCache.get(userCacheKey(user, stop));
    const place = cached ?? resolveOneStop(user, stop);
    memoryCache.set(userCacheKey(user, stop), place);
    results[key] = place;
  }
  return results;
}

async function fetchResolve(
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
      leaveTst: stop.leaveTst,
    })),
  };

  const res = await fetch(apiUrl("/places-api/v1/resolve"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
    signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`places resolve failed: ${res.status}`);
  }
  const data = (await res.json()) as ResolveResponse;
  return data.results ?? {};
}

/** Patch in-memory cache for all of a user's stops within radius of a point. */
export function patchCachedStopsWithinRadius(
  user: string,
  lat: number,
  lon: number,
  place: StopPlaceResult,
  stops: readonly StopPlaceInput[],
): Record<string, StopPlaceResult> {
  const updates: Record<string, StopPlaceResult> = {};
  for (const stop of stops) {
    if (haversineMeters(lat, lon, stop.lat, stop.lon) > OVERRIDE_RADIUS_M) {
      continue;
    }
    const stopKey = buildStopPlaceKey(stop);
    memoryCache.set(userCacheKey(user, stop), place);
    updates[stopKey] = place;
  }
  return updates;
}

export function invalidateUserCacheNear(
  user: string,
  lat: number,
  lon: number,
): void {
  for (const key of memoryCache.keys()) {
    if (!key.startsWith(`${user}\x01`)) continue;
    const stopKey = key.slice(user.length + 1);
    const pos = parseLatLonFromStopKey(stopKey);
    if (!pos) continue;
    if (haversineMeters(lat, lon, pos.lat, pos.lon) <= OVERRIDE_RADIUS_M) {
      memoryCache.delete(key);
    }
  }
}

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
    const fresh = isMockEnabled()
      ? mockResolve(user, uncached)
      : await fetchResolve(user, uncached);
    for (const stop of uncached) {
      const key = buildStopPlaceKey(stop);
      const place = fresh[key];
      if (place) {
        memoryCache.set(userCacheKey(user, stop), place);
        out[key] = place;
      }
    }
  } catch {
    return out;
  }

  return out;
}

export async function reResolveStopsNear(
  user: string,
  lat: number,
  lon: number,
  allStops: readonly StopPlaceInput[],
): Promise<Record<string, StopPlaceResult>> {
  const near = allStops.filter(
    (s) => haversineMeters(lat, lon, s.lat, s.lon) <= OVERRIDE_RADIUS_M,
  );
  for (const stop of near) {
    memoryCache.delete(userCacheKey(user, stop));
  }
  return resolveStopPlaces(user, near);
}

export async function savePlaceOverride(
  input: SavePlaceOverrideInput,
  allStops: readonly StopPlaceInput[],
): Promise<Record<string, StopPlaceResult>> {
  if (isMockEnabled()) {
    mockOverrides.push({
      id: mockOverrideSeq++,
      user: input.user,
      lat: input.lat,
      lon: input.lon,
      radiusM: OVERRIDE_RADIUS_M,
      name: input.name.trim(),
      category: input.category,
      categoryLabel: categoryLabelFor(input.category),
      scope: input.scope,
    });
    const ov = mockOverrides[mockOverrides.length - 1]!;
    const place = placeFromOverride(ov);
    return patchCachedStopsWithinRadius(
      input.user,
      input.lat,
      input.lon,
      place,
      allStops,
    );
  }

  const res = await fetch(apiUrl("/places-api/v1/overrides"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    cache: "no-store",
    signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`save override failed: ${res.status}`);
  }
  const data = (await res.json()) as SaveOverrideResponse;
  invalidateUserCacheNear(input.user, input.lat, input.lon);
  const place = placeFromOverride(data.override);
  return patchCachedStopsWithinRadius(
    input.user,
    input.lat,
    input.lon,
    place,
    allStops,
  );
}

export async function deletePlaceOverride(
  id: number,
  user: string,
  anchor: { lat: number; lon: number },
  allStops: readonly StopPlaceInput[],
): Promise<Record<string, StopPlaceResult>> {
  if (isMockEnabled()) {
    const idx = mockOverrides.findIndex((o) => o.id === id);
    if (idx >= 0) mockOverrides.splice(idx, 1);
    invalidateUserCacheNear(user, anchor.lat, anchor.lon);
    return reResolveStopsNear(user, anchor.lat, anchor.lon, allStops);
  }

  const res = await fetch(apiUrl(`/places-api/v1/overrides/${id}`), {
    method: "DELETE",
    credentials: "include",
    cache: "no-store",
    signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`delete override failed: ${res.status}`);
  }
  invalidateUserCacheNear(user, anchor.lat, anchor.lon);
  return reResolveStopsNear(user, anchor.lat, anchor.lon, allStops);
}

export function getCachedStopPlace(
  user: string,
  stop: StopPlaceInput,
): StopPlaceResult | undefined {
  return memoryCache.get(userCacheKey(user, stop));
}

/** @internal test helper */
export function clearStopPlacesCache(): void {
  memoryCache.clear();
  mockOverrides.length = 0;
  mockOverrideSeq = 1;
}