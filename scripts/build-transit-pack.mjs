#!/usr/bin/env node
/**
 * Fetches MTA GTFS + Citi Bike GBFS and compiles public/data/nyc-transit-pack.json.
 * Zero runtime dependencies; uses Node fetch + system unzip.
 */
import {
  createWriteStream,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = join(__dirname, "../public/data/nyc-transit-pack.json");

const FEEDS = {
  subway: "https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip",
  lirr: "https://rrgtfsfeeds.s3.amazonaws.com/gtfslirr.zip",
  mnr: "https://rrgtfsfeeds.s3.amazonaws.com/gtfsmnr.zip",
};
const BUS_FEEDS = {
  manhattan: "http://web.mta.info/developers/data/nyct/bus/google_transit_manhattan.zip",
  brooklyn: "http://web.mta.info/developers/data/nyct/bus/google_transit_brooklyn.zip",
  queens: "http://web.mta.info/developers/data/nyct/bus/google_transit_queens.zip",
  bronx: "http://web.mta.info/developers/data/nyct/bus/google_transit_bronx.zip",
  staten_island: "http://web.mta.info/developers/data/nyct/bus/google_transit_staten_island.zip",
  busco: "http://web.mta.info/developers/data/busco/google_transit.zip",
};

const CITIBIKE_URL =
  "https://gbfs.citibikenyc.com/gbfs/en/station_information.json";

const AIRPORTS = [
  { code: "JFK", name: "John F Kennedy Intl", lat: 40.6413, lon: -73.7781, radiusM: 3500 },
  { code: "LGA", name: "LaGuardia", lat: 40.7769, lon: -73.874, radiusM: 2500 },
  { code: "EWR", name: "Newark Liberty Intl", lat: 40.6895, lon: -74.1745, radiusM: 3500 },
  { code: "TEB", name: "Teterboro", lat: 40.8501, lon: -74.0608, radiusM: 1500 },
  { code: "HPN", name: "Westchester County", lat: 41.067, lon: -73.7076, radiusM: 2000 },
  { code: "ISP", name: "Long Island MacArthur", lat: 40.7952, lon: -73.1002, radiusM: 2000 },
  { code: "SWF", name: "Stewart Intl", lat: 41.5041, lon: -74.1048, radiusM: 2500 },
  { code: "BOS", name: "Boston Logan Intl", lat: 42.3656, lon: -71.0096, radiusM: 4000 },
  { code: "DCA", name: "Reagan National", lat: 38.8512, lon: -77.0402, radiusM: 2500 },
  { code: "IAD", name: "Washington Dulles Intl", lat: 38.9531, lon: -77.4565, radiusM: 5000 },
  { code: "BWI", name: "Baltimore/Washington Intl", lat: 39.1774, lon: -76.6684, radiusM: 4000 },
  { code: "PHL", name: "Philadelphia Intl", lat: 39.8744, lon: -75.2424, radiusM: 4000 },
  { code: "ORD", name: "Chicago O'Hare Intl", lat: 41.9742, lon: -87.9073, radiusM: 6000 },
  { code: "MDW", name: "Chicago Midway Intl", lat: 41.786, lon: -87.7524, radiusM: 3000 },
  { code: "LAX", name: "Los Angeles Intl", lat: 33.9416, lon: -118.4085, radiusM: 6000 },
  { code: "SFO", name: "San Francisco Intl", lat: 37.6213, lon: -122.379, radiusM: 5000 },
  { code: "MIA", name: "Miami Intl", lat: 25.7959, lon: -80.287, radiusM: 5000 },
  { code: "FLL", name: "Fort Lauderdale-Hollywood Intl", lat: 26.0726, lon: -80.1527, radiusM: 4000 },
  { code: "ATL", name: "Hartsfield-Jackson Atlanta Intl", lat: 33.6407, lon: -84.4277, radiusM: 7000 },
  { code: "DFW", name: "Dallas/Fort Worth Intl", lat: 32.8998, lon: -97.0403, radiusM: 8000 },
  { code: "DEN", name: "Denver Intl", lat: 39.8561, lon: -104.6737, radiusM: 7000 },
  { code: "SEA", name: "Seattle-Tacoma Intl", lat: 47.4502, lon: -122.3088, radiusM: 5000 },
];

function round5(n) {
  return Math.round(n * 1e5) / 1e5;
}

/** Simple RFC4180-ish CSV parse. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length === 0) return [];
  const headers = rows[0];
  return rows.slice(1).map((cells) => {
    /** @type {Record<string, string>} */
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cells[idx] ?? "";
    });
    return obj;
  });
}

function readGtfsCsv(dir, name) {
  return parseCsv(readFileSync(join(dir, name), "utf8"));
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fetch failed ${url}: ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

function unzip(zipPath, destDir) {
  mkdirSync(destDir, { recursive: true });
  execFileSync("unzip", ["-q", "-o", zipPath, "-d", destDir], {
    stdio: "pipe",
  });
}

const R = 6_371_000;

function haversineM(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δφ = toRad(lat2 - lat1);
  const Δλ = toRad(lon2 - lon1);
  const a =
    Math.sin(Δφ / 2) ** 2 +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function perpendicularDistanceM(lat, lon, latA, lonA, latB, lonB) {
  const ab = haversineM(latA, lonA, latB, lonB);
  if (ab < 1e-6) return haversineM(lat, lon, latA, lonA);
  const toRad = (d) => (d * Math.PI) / 180;
  const bearing = (la, lo, lb, lob) => {
    const φ1 = toRad(la);
    const φ2 = toRad(lb);
    const Δλ = toRad(lob - lo);
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x =
      Math.cos(φ1) * Math.sin(φ2) -
      Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return Math.atan2(y, x);
  };
  const θ13 = bearing(latA, lonA, lat, lon);
  const θ12 = bearing(latA, lonA, latB, lonB);
  const d13 = haversineM(latA, lonA, lat, lon);
  return (
    Math.abs(
      Math.asin(
        Math.sin(d13 / R) * Math.sin(θ13 - θ12),
      ),
    ) * R
  );
}

function douglasPeucker(points, toleranceM) {
  if (points.length <= 2) return points;
  const first = points[0];
  const last = points[points.length - 1];
  let maxDist = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistanceM(
      points[i].lat,
      points[i].lon,
      first.lat,
      first.lon,
      last.lat,
      last.lon,
    );
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > toleranceM) {
    const left = douglasPeucker(points.slice(0, index + 1), toleranceM);
    const right = douglasPeucker(points.slice(index), toleranceM);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function simplifyPolylineLatLon(points, toleranceM = 40) {
  const simplified = douglasPeucker(points, toleranceM);
  return simplified.map((p) => [round5(p.lat), round5(p.lon)]);
}

function complexIdForStop(stopRow, parentById) {
  if (stopRow.parent_station) return stopRow.parent_station;
  if (stopRow.location_type === "1") return stopRow.stop_id;
  return stopRow.stop_id;
}

function buildSubway(gtfsDir) {
  const stops = readGtfsCsv(gtfsDir, "stops.txt");
  const routes = readGtfsCsv(gtfsDir, "routes.txt");
  const transfers = readGtfsCsv(gtfsDir, "transfers.txt");
  const trips = readGtfsCsv(gtfsDir, "trips.txt");
  const stopTimes = readGtfsCsv(gtfsDir, "stop_times.txt");
  const shapes = readGtfsCsv(gtfsDir, "shapes.txt");

  const stopById = new Map(stops.map((s) => [s.stop_id, s]));
  const parentStops = stops.filter((s) => s.location_type === "1");
  const complexes = parentStops.map((s) => ({
    id: s.stop_id,
    name: s.stop_name,
    lat: round5(Number(s.stop_lat)),
    lon: round5(Number(s.stop_lon)),
    routes: [],
    transferTo: [],
  }));
  const complexById = new Map(complexes.map((c) => [c.id, c]));

  const routeColors = new Map();
  for (const r of routes) {
    const id = r.route_short_name || r.route_id;
    routeColors.set(r.route_id, {
      id,
      colorHex: (r.route_color || "808080").replace(/^#?/, ""),
      textColorHex: (r.route_text_color || "FFFFFF").replace(/^#?/, ""),
    });
  }

  for (const t of transfers) {
    if (t.transfer_type !== "2") continue;
    const fromC = complexIdForStop(
      stopById.get(t.from_stop_id) ?? { stop_id: t.from_stop_id },
      complexById,
    );
    const toC = complexIdForStop(
      stopById.get(t.to_stop_id) ?? { stop_id: t.to_stop_id },
      complexById,
    );
    if (fromC === toC) continue;
    const a = complexById.get(fromC);
    const b = complexById.get(toC);
    if (a && b && !a.transferTo.includes(toC)) a.transferTo.push(toC);
    if (a && b && !b.transferTo.includes(fromC)) b.transferTo.push(fromC);
  }

  const tripsByRoute = new Map();
  for (const t of trips) {
    const list = tripsByRoute.get(t.route_id) ?? [];
    list.push(t);
    tripsByRoute.set(t.route_id, list);
  }

  const stopTimesByTrip = new Map();
  for (const st of stopTimes) {
    const list = stopTimesByTrip.get(st.trip_id) ?? [];
    list.push(st);
    stopTimesByTrip.set(st.trip_id, list);
  }

  const shapePoints = new Map();
  for (const sh of shapes) {
    const list = shapePoints.get(sh.shape_id) ?? [];
    list.push({
      lat: Number(sh.shape_pt_lat),
      lon: Number(sh.shape_pt_lon),
      seq: Number(sh.shape_pt_sequence),
    });
    shapePoints.set(sh.shape_id, list);
  }
  for (const [id, list] of shapePoints) {
    list.sort((a, b) => a.seq - b.seq);
    shapePoints.set(
      id,
      list.map((p) => ({ lat: p.lat, lon: p.lon })),
    );
  }

  /** @type {Array<{id:string,colorHex:string,textColorHex:string,stations:string[],polyline:[number,number][]}>} */
  const routeMetas = [];

  for (const r of routes) {
    const meta = routeColors.get(r.route_id);
    if (!meta) continue;
    const routeTrips = tripsByRoute.get(r.route_id) ?? [];
    if (routeTrips.length === 0) continue;
    const trip = routeTrips[0];
    const times = (stopTimesByTrip.get(trip.trip_id) ?? []).sort(
      (a, b) => Number(a.stop_sequence) - Number(b.stop_sequence),
    );
    const stationSeq = [];
    for (const st of times) {
      const stop = stopById.get(st.stop_id);
      if (!stop) continue;
      const cid = complexIdForStop(stop, complexById);
      if (stationSeq.at(-1) !== cid) stationSeq.push(cid);
    }
    let polylinePts = [];
    if (trip.shape_id && shapePoints.has(trip.shape_id)) {
      polylinePts = shapePoints.get(trip.shape_id);
    } else {
      polylinePts = stationSeq
        .map((cid) => complexById.get(cid))
        .filter(Boolean)
        .map((c) => ({ lat: c.lat, lon: c.lon }));
    }
    routeMetas.push({
      id: meta.id,
      colorHex: meta.colorHex,
      textColorHex: meta.textColorHex,
      stations: stationSeq,
      polyline: simplifyPolylineLatLon(polylinePts, 40),
    });
  }

  for (const c of complexes) c.routes = [];
  for (const rm of routeMetas) {
    for (const cid of rm.stations) {
      const c = complexById.get(cid);
      if (c && !c.routes.includes(rm.id)) c.routes.push(rm.id);
    }
  }

  for (const c of complexes) {
    c.routes.sort();
    c.transferTo.sort();
  }

  return { complexes, routes: routeMetas };
}

function buildCommuterRail(gtfsDir, prefix) {
  const stops = readGtfsCsv(gtfsDir, "stops.txt");
  const routes = readGtfsCsv(gtfsDir, "routes.txt");
  const trips = readGtfsCsv(gtfsDir, "trips.txt");
  const stopTimes = readGtfsCsv(gtfsDir, "stop_times.txt");
  const shapes = readGtfsCsv(gtfsDir, "shapes.txt");

  const stations = stops.map((s) => ({
    id: `${prefix}-${s.stop_id}`,
    name: s.stop_name,
    lat: round5(Number(s.stop_lat)),
    lon: round5(Number(s.stop_lon)),
  }));
  const stationById = new Map(stations.map((s) => [s.id.replace(`${prefix}-`, ""), s]));

  const shapePoints = new Map();
  for (const sh of shapes) {
    const list = shapePoints.get(sh.shape_id) ?? [];
    list.push({
      lat: Number(sh.shape_pt_lat),
      lon: Number(sh.shape_pt_lon),
      seq: Number(sh.shape_pt_sequence),
    });
    shapePoints.set(sh.shape_id, list);
  }
  for (const [id, list] of shapePoints) {
    list.sort((a, b) => a.seq - b.seq);
    shapePoints.set(
      id,
      list.map((p) => ({ lat: p.lat, lon: p.lon })),
    );
  }

  const tripsByRoute = new Map();
  for (const t of trips) {
    const list = tripsByRoute.get(t.route_id) ?? [];
    list.push(t);
    tripsByRoute.set(t.route_id, list);
  }
  const stopTimesByTrip = new Map();
  for (const st of stopTimes) {
    const list = stopTimesByTrip.get(st.trip_id) ?? [];
    list.push(st);
    stopTimesByTrip.set(st.trip_id, list);
  }

  const branches = [];
  for (const r of routes) {
    const routeTrips = tripsByRoute.get(r.route_id) ?? [];
    if (routeTrips.length === 0) continue;
    const trip = routeTrips[0];
    const times = (stopTimesByTrip.get(trip.trip_id) ?? []).sort(
      (a, b) => Number(a.stop_sequence) - Number(b.stop_sequence),
    );
    const stationIds = times
      .map((st) => stationById.get(st.stop_id))
      .filter(Boolean)
      .map((s) => s.id);
    const deduped = stationIds.filter((id, i) => id !== stationIds[i - 1]);
    let polylinePts = [];
    if (trip.shape_id && shapePoints.has(trip.shape_id)) {
      polylinePts = shapePoints.get(trip.shape_id);
    } else {
      polylinePts = deduped
        .map((id) => stations.find((s) => s.id === id))
        .filter(Boolean)
        .map((s) => ({ lat: s.lat, lon: s.lon }));
    }
    branches.push({
      id: `${prefix}-${r.route_id}`,
      name: r.route_long_name || r.route_short_name || r.route_id,
      colorHex: (r.route_color || "").replace(/^#/, "").toUpperCase(),
      textColorHex: (r.route_text_color || "").replace(/^#/, "").toUpperCase(),
      stations: deduped,
      polyline: simplifyPolylineLatLon(polylinePts, 80),
    });
  }

  return { stations, branches };
}

function round4(n) {
  return Math.round(n * 1e4) / 1e4;
}

function buildBusRoutes(gtfsDirs) {
  const byId = new Map();
  for (const gtfsDir of gtfsDirs) {
    const routes = readGtfsCsv(gtfsDir, "routes.txt");
    const trips = readGtfsCsv(gtfsDir, "trips.txt");
    const shapes = readGtfsCsv(gtfsDir, "shapes.txt");

    const shapesById = new Map();
    for (const s of shapes) {
      let arr = shapesById.get(s.shape_id);
      if (!arr) {
        arr = [];
        shapesById.set(s.shape_id, arr);
      }
      arr.push({
        seq: Number(s.shape_pt_sequence),
        lat: Number(s.shape_pt_lat),
        lon: Number(s.shape_pt_lon),
      });
    }

    const routeShapes = new Map();
    for (const t of trips) {
      if (!t.shape_id) continue;
      let set = routeShapes.get(t.route_id);
      if (!set) {
        set = new Set();
        routeShapes.set(t.route_id, set);
      }
      set.add(t.shape_id);
    }

    for (const r of routes) {
      const id = (r.route_short_name || r.route_id || "").trim();
      if (!id) continue;
      const sids = routeShapes.get(r.route_id);
      if (!sids) continue;
      let best = null;
      for (const sid of sids) {
        const pts = shapesById.get(sid);
        if (pts && (!best || pts.length > best.length)) best = pts;
      }
      if (!best || best.length < 2) continue;
      best.sort((a, b) => a.seq - b.seq);
      const simplified = douglasPeucker(best, 100).map((p) => [
        round4(p.lat),
        round4(p.lon),
      ]);
      const prev = byId.get(id);
      if (!prev || simplified.length > prev.polyline.length) {
        byId.set(id, { id, polyline: simplified });
      }
    }
  }
  return {
    routes: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

async function fetchCitibike() {
  const res = await fetch(CITIBIKE_URL);
  if (!res.ok) throw new Error(`Citi Bike GBFS: ${res.status}`);
  const json = await res.json();
  const stations = json?.data?.stations ?? [];
  /** @type {[number, number][]} */
  const docks = [];
  for (const s of stations) {
    if (s.lat == null || s.lon == null) continue;
    docks.push([round5(s.lat), round5(s.lon)]);
  }
  return docks;
}

function computeBbox(parts) {
  let minLat = Infinity;
  let minLon = Infinity;
  let maxLat = -Infinity;
  let maxLon = -Infinity;
  const ingest = (lat, lon) => {
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
  };
  for (const c of parts.subway.complexes) ingest(c.lat, c.lon);
  for (const s of parts.lirr.stations) ingest(s.lat, s.lon);
  for (const s of parts.mnr.stations) ingest(s.lat, s.lon);
  for (const d of parts.citibike) ingest(d[0], d[1]);
  for (const a of parts.airports) ingest(a.lat, a.lon);
  return [round5(minLat), round5(minLon), round5(maxLat), round5(maxLon)];
}

async function main() {
  const work = mkdtempSync(join(tmpdir(), "transit-pack-"));
  try {
    const subwayDir = join(work, "subway");
    const lirrDir = join(work, "lirr");
    const mnrDir = join(work, "mnr");
    const subwayZip = join(work, "subway.zip");
    const lirrZip = join(work, "lirr.zip");
    const mnrZip = join(work, "mnr.zip");

    console.log("Downloading feeds…");
    await Promise.all([
      download(FEEDS.subway, subwayZip),
      download(FEEDS.lirr, lirrZip),
      download(FEEDS.mnr, mnrZip),
    ]);
    unzip(subwayZip, subwayDir);
    unzip(lirrZip, lirrDir);
    unzip(mnrZip, mnrDir);

    console.log("Building subway pack…");
    const subway = buildSubway(subwayDir);
    console.log("Building commuter rail…");
    const lirr = buildCommuterRail(lirrDir, "lirr");
    const mnr = buildCommuterRail(mnrDir, "mnr");
    console.log("Downloading MTA bus feeds…");
    const busEntries = Object.entries(BUS_FEEDS);
    const busDirs = [];
    await Promise.all(
      busEntries.map(async ([name, url]) => {
        const zip = join(work, `bus_${name}.zip`);
        const dir = join(work, `bus_${name}`);
        await download(url, zip);
        unzip(zip, dir);
        busDirs.push(dir);
      }),
    );
    console.log("Building MTA bus routes…");
    const bus = buildBusRoutes(busDirs);

    console.log("Fetching Citi Bike…");
    const citibike = await fetchCitibike();

    const pack = {
      v: 1,
      generatedAt: new Date().toISOString().slice(0, 10),
      subway,
      lirr,
      mnr,
      bus,
      citibike,
      airports: AIRPORTS.map((a) => ({
        ...a,
        lat: round5(a.lat),
        lon: round5(a.lon),
      })),
    };
    pack.bbox = computeBbox(pack);

    mkdirSync(dirname(OUT_PATH), { recursive: true });
    const json = JSON.stringify(pack);
    writeFileSync(OUT_PATH, json);

    const { gzipSync } = await import("node:zlib");
    const gz = gzipSync(Buffer.from(json));
    const kb = (json.length / 1024).toFixed(1);
    const gzKb = (gz.length / 1024).toFixed(1);
    console.log(
      `Wrote ${OUT_PATH} (${kb} KB raw, ${gzKb} KB gzip) — ` +
        `${subway.complexes.length} complexes, ${subway.routes.length} routes, ` +
        `${citibike.length} docks`,
    );
    if (json.length > 450 * 1024) {
      console.warn("Warning: pack exceeds 450 KB target");
    }
    if (gz.length > 150 * 1024) {
      console.warn("Warning: gzip exceeds 150 KB target");
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});