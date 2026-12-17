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

export type PlaceConfidence = "high" | "medium" | "low";
export type PlaceSource = "inferred" | "cache" | "google" | "fallback";

export type NearbyPlace = {
  name: string;
  category: PlaceCategory;
  categoryLabel: string;
  distanceM: number;
};

export type ResolvedStopPlace = {
  name: string | null;
  category: PlaceCategory;
  categoryLabel: string;
  address: string | null;
  nearby: NearbyPlace[];
  source: PlaceSource;
  confidence: PlaceConfidence;
};

export type StopPlaceInput = {
  lat: number;
  lon: number;
  arriveTst: number;
  leaveTst: number;
};

export function buildStopPlaceKey(stop: StopPlaceInput): string {
  return `${stop.lat.toFixed(4)},${stop.lon.toFixed(4)}:${stop.arriveTst}`;
}

type ResolveResponse = {
  results: Record<string, ResolvedStopPlace>;
};

const memoryCache = new Map<string, ResolvedStopPlace>();
const PLACES_TIMEOUT_MS = 10_000;

const MOCK_PLACES: Omit<ResolvedStopPlace, "nearby">[] = [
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
    name: "Equinox Capitol Hill",
    category: "gym",
    categoryLabel: "Gym",
    address: "814 E Pike St, Seattle",
    source: "google",
    confidence: "high",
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

function mockPlaceForKey(key: string): ResolvedStopPlace {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  const base = MOCK_PLACES[hash % MOCK_PLACES.length]!;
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

function mockResolve(
  stops: readonly StopPlaceInput[],
): Record<string, ResolvedStopPlace> {
  const results: Record<string, ResolvedStopPlace> = {};
  for (const stop of stops) {
    const key = buildStopPlaceKey(stop);
    results[key] = memoryCache.get(key) ?? mockPlaceForKey(key);
    memoryCache.set(key, results[key]!);
  }
  return results;
}

async function fetchResolve(
  user: string,
  stops: readonly StopPlaceInput[],
): Promise<Record<string, ResolvedStopPlace>> {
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

/** Resolve stop labels; uses in-memory cache and never throws. */
export async function resolveStopPlaces(
  user: string,
  stops: readonly StopPlaceInput[],
): Promise<Record<string, ResolvedStopPlace>> {
  if (!stops.length) return {};

  const uncached: StopPlaceInput[] = [];
  const out: Record<string, ResolvedStopPlace> = {};

  for (const stop of stops) {
    const key = buildStopPlaceKey(stop);
    const hit = memoryCache.get(key);
    if (hit) out[key] = hit;
    else uncached.push(stop);
  }

  if (!uncached.length) return out;

  try {
    const fresh = isMockEnabled()
      ? mockResolve(uncached)
      : await fetchResolve(user, uncached);
    for (const [key, place] of Object.entries(fresh)) {
      memoryCache.set(key, place);
      out[key] = place;
    }
  } catch {
    return out;
  }

  return out;
}

export function getCachedStopPlace(key: string): ResolvedStopPlace | undefined {
  return memoryCache.get(key);
}

/** @internal test helper */
export function clearStopPlacesCache(): void {
  memoryCache.clear();
}