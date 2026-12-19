import type { RecorderLocation } from "@/types/contracts";

export type LocationDefaults = { user: string; device: string };

/** OwnTracks Recorder uses Unix seconds; guard ms mistakes. */
export function normalizeTst(tst: number): number {
  if (!Number.isFinite(tst)) return 0;
  if (tst > 1e12) return Math.floor(tst / 1000);
  return tst;
}

/** Parse Recorder /api/0/locations JSON: wrapped `{ data }`, plain array, or GeoJSON. */
export function parseLocationsResponse(
  payload: unknown,
  defaults?: LocationDefaults,
): RecorderLocation[] {
  const rows = unwrapLocationRows(payload);
  return rows
    .map((row) => rowToLocation(row, defaults))
    .filter((loc): loc is RecorderLocation => loc !== null);
}

function unwrapLocationRows(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];

  const obj = payload as Record<string, unknown>;

  if (Array.isArray(obj.data)) return obj.data;

  if (obj.type === "FeatureCollection" && Array.isArray(obj.features)) {
    return obj.features;
  }

  if (obj.type === "Feature") return [payload];

  if (tstFromUnknown(obj.tst) !== null) return [payload];

  return [];
}

function rowToLocation(
  row: unknown,
  defaults?: LocationDefaults,
): RecorderLocation | null {
  if (!row || typeof row !== "object") return null;

  const r = row as Record<string, unknown>;

  if (r.type === "Feature") {
    const geom = r.geometry as { type?: string; coordinates?: number[] } | undefined;
    const props = (r.properties ?? {}) as Record<string, unknown>;
    if (geom?.type === "Point" && Array.isArray(geom.coordinates)) {
      const [lon, lat] = geom.coordinates as [number, number];
      return buildLocation({ ...props, lat, lon }, defaults);
    }
    return buildLocation(props, defaults);
  }

  return buildLocation(r, defaults);
}

function buildLocation(
  r: Record<string, unknown>,
  defaults?: LocationDefaults,
): RecorderLocation | null {
  const tst = tstFromUnknown(r.tst);
  if (tst === null) return null;

  const lat = num(r.lat);
  const lon = num(r.lon);
  if (lat === null || lon === null) return null;

  const username =
    str(r.username) ?? str(r.user) ?? defaults?.user ?? "";
  const device = str(r.device) ?? defaults?.device ?? "";
  if (!username || !device) return null;

  const topic =
    str(r.topic) ?? `owntracks/${username}/${device}`;

  const loc: RecorderLocation = {
    tst,
    lat,
    lon,
    username,
    device,
    topic,
  };

  const acc = num(r.acc);
  if (acc !== null) loc.acc = acc;
  const alt = num(r.alt);
  if (alt !== null) loc.alt = alt;
  const batt = num(r.batt);
  if (batt !== null) loc.batt = batt;
  const vel = num(r.vel);
  if (vel !== null) loc.vel = vel;
  const cog = num(r.cog);
  if (cog !== null) loc.cog = cog;
  const tid = str(r.tid);
  if (tid !== undefined) loc.tid = tid;
  const type = str(r._type);
  if (type !== undefined) loc._type = type;
  const addr = str(r.addr);
  if (addr !== undefined) loc.addr = addr;
  const name = str(r.name);
  if (name !== undefined) loc.name = name;
  const face = str(r.face);
  if (face !== undefined) loc.face = face;
  const isotst = str(r.isotst);
  if (isotst !== undefined) loc.isotst = isotst;
  const disptst = str(r.disptst);
  if (disptst !== undefined) loc.disptst = disptst;
  const ghash = str(r.ghash);
  if (ghash !== undefined) loc.ghash = ghash;
  const cc = str(r.cc);
  if (cc !== undefined) loc.cc = cc;
  const locality = str(r.locality);
  if (locality !== undefined) loc.locality = locality;

  return loc;
}

export function tstFromUnknown(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return normalizeTst(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return normalizeTst(n);
  }
  return null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function str(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  return undefined;
}