import { haversineMeters, type LatLon } from "@/lib/geo/distance";
import { apiUrl } from "@/lib/config";

export interface SubwayComplex {
  id: string;
  name: string;
  lat: number;
  lon: number;
  routes: string[];
  transferTo: string[];
}

export interface SubwayRouteMeta {
  id: string;
  colorHex: string;
  textColorHex: string;
  stations: string[];
  polyline: [number, number][];
}

export interface CommuterStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface CommuterBranch {
  id: string;
  name?: string;
  stations: string[];
  polyline: [number, number][];
}

export interface PackAirport {
  code: string;
  name: string;
  lat: number;
  lon: number;
  radiusM: number;
}

export interface NycTransitPackJson {
  v: number;
  generatedAt?: string;
  bbox: [number, number, number, number];
  subway: {
    complexes: SubwayComplex[];
    routes: SubwayRouteMeta[];
  };
  lirr: { stations: CommuterStation[]; branches: CommuterBranch[] };
  mnr: { stations: CommuterStation[]; branches: CommuterBranch[] };
  citibike: [number, number][];
  airports: PackAirport[];
}

const GRID_DEG = 0.025;

function cellKey(lat: number, lon: number): string {
  const cy = Math.floor(lat / GRID_DEG);
  const cx = Math.floor(lon / GRID_DEG);
  return `${cy}:${cx}`;
}

function pointInBbox(
  lat: number,
  lon: number,
  bbox: [number, number, number, number],
): boolean {
  const [minLat, minLon, maxLat, maxLon] = bbox;
  return lat >= minLat && lat <= maxLat && lon >= minLon && lon <= maxLon;
}

export interface TransitPackIndex {
  raw: NycTransitPackJson;
  bbox: [number, number, number, number];
  subwayById: Map<string, SubwayComplex>;
  subwayRoutesById: Map<string, SubwayRouteMeta>;
  subwayGrid: Map<string, SubwayComplex[]>;
  lirrById: Map<string, CommuterStation>;
  lirrGrid: Map<string, CommuterStation[]>;
  mnrById: Map<string, CommuterStation>;
  mnrGrid: Map<string, CommuterStation[]>;
  citibikeGrid: Map<string, [number, number][]>;
  citibike: [number, number][];
  airports: PackAirport[];
}

function indexPoints<T extends LatLon>(
  items: T[],
): Map<string, T[]> {
  const grid = new Map<string, T[]>();
  for (const item of items) {
    const key = cellKey(item.lat, item.lon);
    const bucket = grid.get(key) ?? [];
    bucket.push(item);
    grid.set(key, bucket);
  }
  return grid;
}

export function buildTransitPackIndex(pack: NycTransitPackJson): TransitPackIndex {
  const subwayById = new Map(pack.subway.complexes.map((c) => [c.id, c]));
  const subwayRoutesById = new Map(pack.subway.routes.map((r) => [r.id, r]));
  const lirrById = new Map(pack.lirr.stations.map((s) => [s.id, s]));
  const mnrById = new Map(pack.mnr.stations.map((s) => [s.id, s]));

  return {
    raw: pack,
    bbox: pack.bbox,
    subwayById,
    subwayRoutesById,
    subwayGrid: indexPoints(pack.subway.complexes),
    lirrById,
    lirrGrid: indexPoints(pack.lirr.stations),
    mnrById,
    mnrGrid: indexPoints(pack.mnr.stations),
    citibikeGrid: buildCitibikeGrid(pack.citibike),
    citibike: pack.citibike,
    airports: pack.airports,
  };
}

export function isInsideTransitPack(
  lat: number,
  lon: number,
  pack: TransitPackIndex,
): boolean {
  return pointInBbox(lat, lon, pack.bbox);
}

function neighboringCellKeys(lat: number, lon: number, radiusM: number): string[] {
  const pad =
    radiusM / 111_000 + 0.02;
  const keys = new Set<string>();
  for (let dLat = -pad; dLat <= pad; dLat += GRID_DEG) {
    for (let dLon = -pad; dLon <= pad; dLon += GRID_DEG) {
      keys.add(cellKey(lat + dLat, lon + dLon));
    }
  }
  keys.add(cellKey(lat, lon));
  return [...keys];
}

export interface NearbyComplex {
  complex: SubwayComplex;
  distanceM: number;
}

export function nearestSubwayComplexes(
  lat: number,
  lon: number,
  pack: TransitPackIndex,
  limit = 3,
  maxRadiusM = 1200,
): NearbyComplex[] {
  const hits: NearbyComplex[] = [];
  for (const key of neighboringCellKeys(lat, lon, maxRadiusM)) {
    const bucket = pack.subwayGrid.get(key);
    if (!bucket) continue;
    for (const complex of bucket) {
      const distanceM = haversineMeters(lat, lon, complex.lat, complex.lon);
      if (distanceM <= maxRadiusM) hits.push({ complex, distanceM });
    }
  }
  hits.sort((a, b) => a.distanceM - b.distanceM);
  const seen = new Set<string>();
  const out: NearbyComplex[] = [];
  for (const h of hits) {
    if (seen.has(h.complex.id)) continue;
    seen.add(h.complex.id);
    out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}

export interface NearbyDock {
  lat: number;
  lon: number;
  distanceM: number;
}

export function nearestCitibikeDocks(
  lat: number,
  lon: number,
  pack: TransitPackIndex,
  limit = 3,
  maxRadiusM = 200,
): NearbyDock[] {
  const hits: NearbyDock[] = [];
  for (const key of neighboringCellKeys(lat, lon, maxRadiusM)) {
    const bucket = pack.citibikeGrid.get(key);
    if (!bucket) continue;
    for (const [dockLat, dockLon] of bucket) {
      const distanceM = haversineMeters(lat, lon, dockLat, dockLon);
      if (distanceM <= maxRadiusM) {
        hits.push({ lat: dockLat, lon: dockLon, distanceM });
      }
    }
  }
  hits.sort((a, b) => a.distanceM - b.distanceM);
  return hits.slice(0, limit);
}

export interface NearbyCommuterStation {
  station: CommuterStation;
  distanceM: number;
  system: "lirr" | "mnr";
}

function nearestCommuterFromGrid(
  lat: number,
  lon: number,
  grid: Map<string, CommuterStation[]>,
  system: "lirr" | "mnr",
  limit: number,
  maxRadiusM: number,
): NearbyCommuterStation[] {
  const hits: NearbyCommuterStation[] = [];
  for (const key of neighboringCellKeys(lat, lon, maxRadiusM)) {
    const bucket = grid.get(key);
    if (!bucket) continue;
    for (const station of bucket) {
      const distanceM = haversineMeters(lat, lon, station.lat, station.lon);
      if (distanceM <= maxRadiusM) {
        hits.push({ station, distanceM, system });
      }
    }
  }
  hits.sort((a, b) => a.distanceM - b.distanceM);
  return hits.slice(0, limit);
}

export function nearestCommuterStations(
  lat: number,
  lon: number,
  pack: TransitPackIndex,
  limit = 3,
  maxRadiusM = 1500,
): NearbyCommuterStation[] {
  const merged = [
    ...nearestCommuterFromGrid(
      lat,
      lon,
      pack.lirrGrid,
      "lirr",
      limit,
      maxRadiusM,
    ),
    ...nearestCommuterFromGrid(
      lat,
      lon,
      pack.mnrGrid,
      "mnr",
      limit,
      maxRadiusM,
    ),
  ];
  merged.sort((a, b) => a.distanceM - b.distanceM);
  return merged.slice(0, limit);
}

/** Minimum distance from a point to a polyline ([lat,lon] vertices). */
export function distanceToPolylineM(
  lat: number,
  lon: number,
  polyline: [number, number][],
): number {
  if (polyline.length === 0) return Infinity;
  if (polyline.length === 1) {
    return haversineMeters(lat, lon, polyline[0][0], polyline[0][1]);
  }
  let best = Infinity;
  for (let i = 0; i < polyline.length - 1; i++) {
    const [latA, lonA] = polyline[i];
    const [latB, lonB] = polyline[i + 1];
    const d = pointToSegmentM(lat, lon, latA, lonA, latB, lonB);
    if (d < best) best = d;
  }
  return best;
}

const EARTH_RADIUS_M = 6_371_000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function bearingRad(latA: number, lonA: number, latB: number, lonB: number) {
  const φ1 = toRad(latA);
  const φ2 = toRad(latB);
  const Δλ = toRad(lonB - lonA);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x =
    Math.cos(φ1) * Math.sin(φ2) -
    Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return Math.atan2(y, x);
}

function pointToSegmentM(
  lat: number,
  lon: number,
  latA: number,
  lonA: number,
  latB: number,
  lonB: number,
): number {
  const ab = haversineMeters(latA, lonA, latB, lonB);
  if (ab < 1) return haversineMeters(lat, lon, latA, lonA);
  const θ13 = bearingRad(latA, lonA, lat, lon);
  const θ12 = bearingRad(latA, lonA, latB, lonB);
  const d13 = haversineMeters(latA, lonA, lat, lon);
  return (
    Math.abs(
      Math.asin(Math.sin(d13 / EARTH_RADIUS_M) * Math.sin(θ13 - θ12)),
    ) * EARTH_RADIUS_M
  );
}

export function minDistanceToSubwayTracksM(
  lat: number,
  lon: number,
  pack: TransitPackIndex,
): number {
  let best = Infinity;
  for (const route of pack.raw.subway.routes) {
    const d = distanceToPolylineM(lat, lon, route.polyline);
    if (d < best) best = d;
  }
  return best;
}

export function parseTransitPackJson(data: unknown): TransitPackIndex {
  const pack = data as NycTransitPackJson;
  if (!pack?.subway?.complexes || !pack.bbox) {
    throw new Error("Invalid NYC transit pack JSON");
  }
  return buildTransitPackIndex(pack);
}

function buildCitibikeGrid(
  docks: [number, number][],
): Map<string, [number, number][]> {
  const grid = new Map<string, [number, number][]>();
  for (const coord of docks) {
    const key = cellKey(coord[0], coord[1]);
    const bucket = grid.get(key) ?? [];
    bucket.push(coord);
    grid.set(key, bucket);
  }
  return grid;
}

/** Fetch NYC transit pack in the browser (respects `NEXT_PUBLIC_BASE_PATH`). */
export async function fetchNycTransitPack(): Promise<TransitPackIndex | null> {
  try {
    const res = await fetch(apiUrl("/data/nyc-transit-pack.json"), {
      cache: "force-cache",
    });
    if (!res.ok) return null;
    return parseTransitPackJson(await res.json());
  } catch {
    return null;
  }
}

/** Load pack bundled for tests / SSR (Node or Vitest). */
export async function loadBundledTransitPack(): Promise<TransitPackIndex> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const packPath = path.join(
    process.cwd(),
    "public/data/nyc-transit-pack.json",
  );
  const raw = JSON.parse(await fs.readFile(packPath, "utf8"));
  return parseTransitPackJson(raw);
}