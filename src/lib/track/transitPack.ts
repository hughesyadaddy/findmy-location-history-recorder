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
  /** GTFS route_color, hex without "#". */
  colorHex?: string;
  textColorHex?: string;
  stations: string[];
  polyline: [number, number][];
}

export interface BusRouteMeta {
  id: string;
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
  bus?: { routes: BusRouteMeta[] };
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
  busRoutes: BusRouteMeta[];
  busGrid: Map<string, BusRouteMeta[]>;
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
    busRoutes: pack.bus?.routes ?? [],
    busGrid: buildBusGrid(pack.bus?.routes ?? []),
    citibikeGrid: buildCitibikeGrid(pack.citibike),
    citibike: pack.citibike,
    airports: pack.airports,
  };
}

/** Tight NYC metro transit bounding box (5 boroughs + LIRR + Metro-North). */
export function isInsideNycMetro(lat: number, lon: number): boolean {
  return lat >= 40.45 && lat <= 41.35 && lon >= -74.3 && lon <= -73.0;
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

function pointToSegmentM(
  lat: number,
  lon: number,
  latA: number,
  lonA: number,
  latB: number,
  lonB: number,
): number {
  const cosLat = Math.cos(toRad((latA + latB) / 2));
  const mPerDegLat = (Math.PI / 180) * EARTH_RADIUS_M;
  const mPerDegLon = mPerDegLat * cosLat;
  const ax = lonA * mPerDegLon;
  const ay = latA * mPerDegLat;
  const bx = lonB * mPerDegLon;
  const by = latB * mPerDegLat;
  const px = lon * mPerDegLon;
  const py = lat * mPerDegLat;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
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


function buildBusGrid(routes: BusRouteMeta[]): Map<string, BusRouteMeta[]> {
  const grid = new Map<string, BusRouteMeta[]>();
  for (const route of routes) {
    const cells = new Set<string>();
    for (let i = 0; i < route.polyline.length; i++) {
      const [lat, lon] = route.polyline[i]!;
      cells.add(cellKey(lat, lon));
      if (i > 0) {
        const [pLat, pLon] = route.polyline[i - 1]!;
        const minCy = Math.floor(Math.min(lat, pLat) / GRID_DEG);
        const maxCy = Math.floor(Math.max(lat, pLat) / GRID_DEG);
        const minCx = Math.floor(Math.min(lon, pLon) / GRID_DEG);
        const maxCx = Math.floor(Math.max(lon, pLon) / GRID_DEG);
        for (let cy = minCy; cy <= maxCy; cy++) {
          for (let cx = minCx; cx <= maxCx; cx++) {
            cells.add(`${cy}:${cx}`);
          }
        }
      }
    }
    for (const key of cells) {
      const bucket = grid.get(key) ?? [];
      bucket.push(route);
      grid.set(key, bucket);
    }
  }
  return grid;
}

/** Return MTA bus routes whose spatial cells overlap both endpoints. */
export function candidateBusRoutes(
  startLat: number,
  startLon: number,
  endLat: number,
  endLon: number,
  pack: TransitPackIndex,
  maxRadiusM = 300,
): BusRouteMeta[] {
  if (!pack.busRoutes.length) return [];
  const startRoutes = new Set<BusRouteMeta>();
  for (const key of neighboringCellKeys(startLat, startLon, maxRadiusM)) {
    const bucket = pack.busGrid.get(key);
    if (!bucket) continue;
    for (const r of bucket) startRoutes.add(r);
  }
  if (!startRoutes.size) return [];
  const both = new Set<BusRouteMeta>();
  for (const key of neighboringCellKeys(endLat, endLon, maxRadiusM)) {
    const bucket = pack.busGrid.get(key);
    if (!bucket) continue;
    for (const r of bucket) {
      if (startRoutes.has(r)) both.add(r);
    }
  }
  return [...both];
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