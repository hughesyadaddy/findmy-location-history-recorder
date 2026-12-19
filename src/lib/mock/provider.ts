import {
  categoryLabelFor,
  placeFromOverride,
  type StopPlaceInput,
} from "@/lib/api/places";
import type { FetchLastOptions } from "@/lib/api/recorder";
import {
  getMock30DayLocations,
  getMockLastLocations,
  getMockLocationsInRange,
  getMockPeopleList,
  getMockPeopleRecords,
  MOCK_DENSE_BUILDING,
  nudgeMockLastLocations,
  resetMockData,
} from "@/lib/mock/data";
import { DEVICE_NAME } from "@/lib/config";
import type {
  PersonAnchors,
  PlaceOverride,
  PlaceOverrideRequest,
  StopPlaceResult,
} from "@/types/contracts";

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

const DENSE_NEARBY: StopPlaceResult["nearby"] = [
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
  {
    name: "Harbor Roasters",
    category: "cafe",
    categoryLabel: "Cafe",
    distanceM: 31,
  },
];

const MOCK_PLACE_POOL: Omit<StopPlaceResult, "nearby">[] = [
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
    name: null,
    category: "residential",
    categoryLabel: "Residential",
    address: "221B Baker Ln, Seattle",
    source: "fallback",
    confidence: "low",
  },
];

let mockOverrideSeq = 1;
const mockOverrides: PlaceOverride[] = [];

export function mockFetchPeopleList(): Promise<string[]> {
  return Promise.resolve(getMockPeopleList());
}

export function mockFetchLastLocations(
  opts: FetchLastOptions = {},
): Promise<import("@/types/contracts").RecorderLocation[]> {
  const all = getMockLastLocations();
  if (!opts.user && !opts.device) return Promise.resolve(all);
  return Promise.resolve(
    all.filter((loc) => {
      if (opts.user && loc.username !== opts.user) return false;
      if (opts.device && loc.device !== opts.device) return false;
      return true;
    }),
  );
}

export function mockFetchLocations(params: {
  user: string;
  device: string;
  from: string;
  to: string;
}): Promise<import("@/types/contracts").RecorderLocation[]> {
  return Promise.resolve(
    getMockLocationsInRange(params.user, params.device, params.from, params.to),
  );
}

export function mockFetchPerson30DayLocations(
  user: string,
  device: string,
): Promise<import("@/types/contracts").RecorderLocation[]> {
  return Promise.resolve(getMock30DayLocations(user, device));
}

function mockPlaceForKey(key: string, stop: StopPlaceInput): StopPlaceResult {
  const nearDense =
    haversineMeters(
      stop.lat,
      stop.lon,
      MOCK_DENSE_BUILDING.lat,
      MOCK_DENSE_BUILDING.lon,
    ) < 80;

  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  const base = MOCK_PLACE_POOL[hash % MOCK_PLACE_POOL.length]!;
  const place: StopPlaceResult = {
    ...base,
    nearby: nearDense || base.name === "Pure Eats" ? [...DENSE_NEARBY] : [],
  };
  return place;
}

function findOverride(
  user: string,
  lat: number,
  lon: number,
): PlaceOverride | undefined {
  return mockOverrides.find(
    (o) =>
      o.user === user && haversineMeters(o.lat, o.lon, lat, lon) <= o.radiusM,
  );
}

function stopKey(stop: StopPlaceInput): string {
  return `${stop.lat.toFixed(4)},${stop.lon.toFixed(4)}:${stop.arriveTst}`;
}

export function mockResolveStopPlaces(
  user: string,
  stops: readonly StopPlaceInput[],
): Record<string, StopPlaceResult> {
  const out: Record<string, StopPlaceResult> = {};
  for (const stop of stops) {
    const key = stopKey(stop);
    const ov = findOverride(user, stop.lat, stop.lon);
    out[key] = ov ? placeFromOverride(ov) : mockPlaceForKey(key, stop);
  }
  return out;
}

export function mockSavePlaceOverride(
  req: PlaceOverrideRequest,
): PlaceOverride {
  const override: PlaceOverride = {
    id: mockOverrideSeq++,
    user: req.user,
    lat: req.lat,
    lon: req.lon,
    radiusM: req.radiusM,
    name: req.name.trim(),
    category: req.category,
    categoryLabel: categoryLabelFor(req.category),
    scope: "person",
  };
  mockOverrides.push(override);
  return override;
}

export function mockDeletePlaceOverride(id: number): void {
  const idx = mockOverrides.findIndex((o) => o.id === id);
  if (idx >= 0) mockOverrides.splice(idx, 1);
}

export function mockFetchPersonAnchors(user: string): Promise<PersonAnchors> {
  const person = getMockPeopleRecords().find((p) => p.user === user);
  if (!person) {
    return Promise.resolve({ user, home: null, work: null });
  }
  const history = person.history30d;
  const home = history[0];
  const work = history[Math.floor(history.length / 3)];
  return Promise.resolve({
    user,
    home: home
      ? { lat: home.lat, lon: home.lon, label: "Home" }
      : null,
    work: work
      ? { lat: work.lat, lon: work.lon, label: "Work" }
      : null,
  });
}

export function mockFetchPlacesHealth(): Promise<{
  ok: boolean;
  version: string;
}> {
  return Promise.resolve({ ok: true, version: "mock-1.3" });
}

/** Reset mock world + overrides (tests). */
export function resetMockProvider(): void {
  resetMockData();
  mockOverrides.length = 0;
  mockOverrideSeq = 1;
}

export { nudgeMockLastLocations, resetMockData, DEVICE_NAME };