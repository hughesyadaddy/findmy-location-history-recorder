import { describe, expect, it } from "vitest";
import type { GapSegment, RecorderLocation, StopSegment, TripSegment } from "@/types/contracts";
import {
  buildTripRoute,
  FILLET_CUT_M,
  roundCornersLightly,
} from "@/lib/map/routeGeometry";
import { buildTripsGeoJson } from "@/lib/map/geojson";
import { loadBundledTransitPack } from "@/lib/track/transitPack";
import { analyzeTrack } from "@/lib/track";

function loc(tst: number, lat: number, lon: number, acc = 15): RecorderLocation {
  return { username: "u", device: "d", topic: "t", lat, lon, tst, acc };
}

function distToSegmentM(p: [number, number], a: [number, number], b: [number, number]): number {
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 110_540;
  const px = p[0] * kx, py = p[1] * ky;
  const ax = a[0] * kx, ay = a[1] * ky;
  const bx = b[0] * kx, by = b[1] * ky;
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function maxDeviationM(fixes: [number, number][], line: [number, number][]): number {
  let worst = 0;
  for (const f of fixes) {
    let best = Infinity;
    for (let i = 1; i < line.length; i++) {
      best = Math.min(best, distToSegmentM(f, line[i - 1]!, line[i]!));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

const trip = (startTst: number, endTst: number): TripSegment => ({
  kind: "trip",
  id: `trip-${startTst}`,
  startTst,
  endTst,
  distanceM: 3000,
  pointTsts: [],
});

describe("route lines follow the recorded fixes", () => {
  it("passes through every kept fix with straight segments", () => {
    const pts = [
      loc(10, 40.75, -73.95),
      loc(300, 40.752, -73.94),
      loc(600, 40.748, -73.93),
      loc(900, 40.753, -73.92),
    ];
    const route = buildTripRoute(trip(10, 900), pts, [], []);
    // Every kept fix is either a vertex, or a corner the light fillet cut by <= FILLET_CUT_M.
    expect(maxDeviationM(pts.map((p) => [p.lon, p.lat]), route.coordinates)).toBeLessThanOrEqual(
      FILLET_CUT_M,
    );
    expect(route.fixes).toEqual(pts.map((p) => [p.lon, p.lat]));
  });

  it("does not collapse an out-and-back trip to its endpoints", () => {
    // Previously the smoother treated a there-and-back path as collinear and
    // drew only an arc between the identical start and end. The far end is
    // two fixes so it is not treated as a single-point GPS spike.
    const pts = [
      loc(10, 40.75, -73.95),
      loc(300, 40.75, -73.93),
      loc(600, 40.75, -73.91),
      loc(900, 40.751, -73.91),
      loc(1200, 40.75, -73.93),
      loc(1500, 40.75, -73.95),
    ];
    const fc = buildTripsGeoJson([trip(10, 1500)], pts, null, [], []);
    const line = fc.features[0]!.geometry.coordinates as [number, number][];
    expect(line.length).toBeGreaterThanOrEqual(5);
    expect(maxDeviationM(pts.map((p) => [p.lon, p.lat]), line)).toBeLessThanOrEqual(
      FILLET_CUT_M,
    );
  });

  it("drops only obvious outliers (bad accuracy) from the line", () => {
    const pts = [
      loc(10, 40.75, -73.95),
      loc(300, 40.752, -73.94),
      loc(600, 40.80, -73.90, 500), // accuracy 500 m: dropped by the analysis filter
      loc(900, 40.748, -73.93),
    ];
    const route = buildTripRoute(trip(10, 900), pts, [], []);
    expect(route.coordinates.some((c) => c[0] === -73.90)).toBe(false);
    expect(route.fixes).toHaveLength(3);
  });

  it("rounds sharp corners only lightly, within a few metres of the fix", () => {
    const a: [number, number] = [-73.95, 40.75];
    const b: [number, number] = [-73.94, 40.75];
    const c: [number, number] = [-73.94, 40.76];
    const rounded = roundCornersLightly([a, b, c]);
    expect(rounded.length).toBeGreaterThan(3);
    expect(maxDeviationM([a, b, c], rounded)).toBeLessThanOrEqual(FILLET_CUT_M);
    // Gentle direction changes stay sharp vertices through the fix.
    const gentle = roundCornersLightly([a, b, [-73.93, 40.7505]]);
    expect(gentle).toContainEqual(b);
  });

  it("anchors the line at the departure and arrival stops", () => {
    const stops: StopSegment[] = [
      { kind: "stop", id: "a", arriveTst: 0, leaveTst: 100, lat: 40.75, lon: -73.951 },
      { kind: "stop", id: "b", arriveTst: 1000, leaveTst: 3000, lat: 40.75, lon: -73.929 },
    ];
    const pts = [loc(300, 40.75, -73.945), loc(700, 40.75, -73.935)];
    const route = buildTripRoute(trip(300, 700), pts, stops, []);
    expect(route.coordinates[0]).toEqual([-73.951, 40.75]);
    expect(route.coordinates[route.coordinates.length - 1]).toEqual([-73.929, 40.75]);
  });
});

describe("subway trips follow the matched track", () => {
  it("draws the 7 train trip from Queens to Hudson Yards along the 7 line", async () => {
    const pack = await loadBundledTransitPack();
    const station = (name: string) => {
      const c = pack.raw.subway.complexes.find(
        (x) => x.name === name && x.routes.some((r) => r.startsWith("7")),
      )!;
      return c;
    };
    const names = ["40 St-Lowery St", "33 St-Rawson St", "Court Sq", "34 St-Hudson Yards"];
    const pts: RecorderLocation[] = [];
    names.forEach((n, i) => {
      const c = station(n);
      pts.push(loc(1000 + i * 310, c.lat, c.lon));
    });
    // arrival dwell fixes
    const hy = station("34 St-Hudson Yards");
    pts.push(loc(1000 + 4 * 310 + 1800, hy.lat, hy.lon));
    const t: TripSegment = {
      ...trip(1000, pts[pts.length - 1]!.tst),
      transport: {
        mode: "subway",
        label: "Subway",
        confidence: "high",
        avgSpeedKmh: 15,
        maxSpeedKmh: 30,
        reason: "NYC Subway · 7",
        source: "geo-local",
        transit: {
          system: "nyc-subway",
          legs: [
            {
              lines: ["7"],
              fromStation: "40 St-Lowery St",
              toStation: "34 St-Hudson Yards",
              colorHex: "B933AD",
              textColorHex: "FFFFFF",
            },
          ],
          transfers: [],
          signals: [],
        },
      },
    };
    const route = buildTripRoute(t, pts, [], [], pack);
    expect(route.snapped).toBe(true);
    const seven = pack.raw.subway.routes.find((r) => r.id === "7")!.polyline;
    // Track vertices added between fixes lie on the 7 line.
    const fixKeys = new Set(pts.map((p) => `${p.lon},${p.lat}`));
    const extra = route.coordinates.filter((c) => !fixKeys.has(`${c[0]},${c[1]}`));
    expect(extra.length).toBeGreaterThan(0);
    for (const c of route.coordinates) {
      const onTrack = seven.some(
        (v, i) =>
          i > 0 &&
          distToSegmentM(c, [seven[i - 1]![1], seven[i - 1]![0]], [v[1], v[0]]) < 5,
      );
      const isFix = fixKeys.has(`${c[0]},${c[1]}`);
      expect(onTrack || isFix).toBe(true);
    }
  });

  it("analysis turns the sparse Queens → Hudson Yards trip into Subway, not Cycling", async () => {
    const pack = await loadBundledTransitPack();
    const st = (name: string) =>
      pack.raw.subway.complexes.find(
        (x) => x.name === name && x.routes.some((r) => r.startsWith("7")),
      )!;
    const base = 1_798_046_400;
    const seq: Array<[number, string, number]> = [
      [0, "40 St-Lowery St", 18],
      [310, "33 St-Rawson St", 29],
      [620, "33 St-Rawson St", 62],
      [930, "Court Sq", 23],
      [1240, "Court Sq", 39],
      [2170, "34 St-Hudson Yards", 13],
      [4340, "34 St-Hudson Yards", 13],
      [5580, "34 St-Hudson Yards", 19],
    ];
    const pts = seq.map(([dt, name, acc]) => {
      const c = st(name);
      return loc(base + dt, c.lat, c.lon, acc);
    });
    // lead-in stop before departure and a long stay after arrival
    const before = [loc(base - 3600, st("40 St-Lowery St").lat, st("40 St-Lowery St").lon)];
    const after = [loc(base + 5580 + 3600, st("34 St-Hudson Yards").lat, st("34 St-Hudson Yards").lon)];
    const all = [...before, ...pts, ...after];
    const a = analyzeTrack(all, all, { nowTst: base + 20_000, transitPack: pack });
    const modes = a.trips.map((t) => t.transport?.mode);
    expect(modes).not.toContain("bike");
  });
});

describe("trip lines end at the trip's own stops (no overshoot)", () => {
  // Synthetic layout (not real places): A -> B is the trip, C is a later stop.
  const A = { lat: 40.7, lon: -74.0 };
  const B = { lat: 40.72, lon: -73.97 };
  const C = { lat: 40.75, lon: -73.93 };
  const stop = (
    id: string,
    arriveTst: number,
    leaveTst: number,
    p: { lat: number; lon: number },
  ): StopSegment => ({ kind: "stop", id, arriveTst, leaveTst, lat: p.lat, lon: p.lon });
  const last = (c: [number, number][]) => c[c.length - 1];

  it("ends at the destination stop that arrived before the trip's recorded end", () => {
    // Like person #29's 12:17-1:50 PM subway trip: destination B arrived at
    // 1:29 PM, before the trip's recorded end 1:50 PM; C comes later.
    const stops = [
      stop("a", 0, 1000, A),
      { ...stop("b", 1720, 23000, B) },
      stop("c", 30000, 33000, C),
    ];
    const pts = [loc(1100, 40.705, -73.995), loc(1400, 40.712, -73.985), loc(1700, 40.7195, -73.9705)];
    const t: TripSegment = { ...trip(1000, 1800), originStopId: "a", destStopId: "b" };
    const route = buildTripRoute(t, pts, stops, []);
    expect(route.coordinates[0]).toEqual([A.lon, A.lat]);
    expect(last(route.coordinates)).toEqual([B.lon, B.lat]);
    expect(route.coordinates).not.toContainEqual([C.lon, C.lat]);
  });

  it("does not run on from the destination to a later stop (driving case)", () => {
    // Like person #29's 8:29-10:07 PM driving trip: ends at C? No: B is the
    // destination and arrived before the recorded end; C is later.
    const stops = [
      stop("a", 0, 1000, A),
      stop("b", 2500, 5000, B),
      stop("c", 5600, 9000, C),
    ];
    const pts = [loc(1000, A.lat, A.lon), loc(1900, 40.71, -73.985), loc(2400, B.lat, B.lon)];
    const t: TripSegment = { ...trip(1000, 2800), originStopId: "a", destStopId: "b" };
    const route = buildTripRoute(t, pts, stops, []);
    expect(last(route.coordinates)).toEqual([B.lon, B.lat]);
    expect(route.coordinates).not.toContainEqual([C.lon, C.lat]);
  });

  it("without linked stop ids, picks the stop in progress at the trip end", () => {
    const stops = [
      stop("a", 0, 1000, A),
      stop("b", 1720, 23000, B),
      stop("c", 30000, 33000, C),
    ];
    const pts = [loc(1100, 40.705, -73.995), loc(1700, 40.7195, -73.9705)];
    const route = buildTripRoute(trip(1000, 1800), pts, stops, []);
    expect(route.coordinates[0]).toEqual([A.lon, A.lat]);
    expect(last(route.coordinates)).toEqual([B.lon, B.lat]);
  });

  it("starts at the stop the trip left from, not an earlier stop", () => {
    const earlier = { lat: 40.66, lon: -74.05 };
    const stops = [
      stop("x", 0, 500, earlier),
      // Origin stop whose recorded leave is slightly after the trip start.
      stop("a", 600, 1100, A),
      stop("b", 2000, 3000, B),
    ];
    const pts = [loc(1200, 40.705, -73.995), loc(1900, 40.7195, -73.9705)];
    const route = buildTripRoute(trip(1000, 2000), pts, stops, []);
    expect(route.coordinates[0]).toEqual([A.lon, A.lat]);
    expect(route.coordinates).not.toContainEqual([earlier.lon, earlier.lat]);
  });

  it("still anchors at departure and arrival stops in the simple case", () => {
    const stops = [stop("a", 0, 100, A), stop("b", 1000, 3000, B)];
    const pts = [loc(300, 40.705, -73.99), loc(700, 40.712, -73.98)];
    const route = buildTripRoute(trip(300, 700), pts, stops, []);
    expect(route.coordinates[0]).toEqual([A.lon, A.lat]);
    expect(last(route.coordinates)).toEqual([B.lon, B.lat]);
  });

  it("does not anchor across a location-off gap at the trip end", () => {
    // Like folder #31's F-train trip: the trip ends, then a gap, then stop B.
    const stops = [stop("a", 0, 1000, A), stop("b", 6000, 9000, B)];
    const pts = [loc(1100, A.lat, A.lon), loc(1400, 40.71, -73.985), loc(1700, 40.715, -73.98)];
    const gap: GapSegment = {
      kind: "gap", id: "g", startTst: 1700, endTst: 6000, durationS: 4300,
      fromLat: 40.715, fromLon: -73.98, toLat: B.lat, toLon: B.lon, movedM: 4000,
    };
    const t: TripSegment = { ...trip(1000, 1700), originStopId: "a", destStopId: "b" };
    const route = buildTripRoute(t, pts, stops, [gap]);
    expect(route.coordinates[0]).toEqual([A.lon, A.lat]);
    expect(last(route.coordinates)).toEqual([-73.98, 40.715]);
    expect(route.coordinates).not.toContainEqual([B.lon, B.lat]);
  });

  it("does not anchor across a location-off gap at the trip start", () => {
    const stops = [stop("a", 0, 1000, A), stop("b", 2000, 9000, B)];
    const pts = [loc(1400, 40.71, -73.985), loc(1700, 40.715, -73.98), loc(1950, B.lat, B.lon)];
    const gap: GapSegment = {
      kind: "gap", id: "g", startTst: 1000, endTst: 1400, durationS: 400,
      fromLat: A.lat, fromLon: A.lon, toLat: 40.71, toLon: -73.985, movedM: 1500,
    };
    const t: TripSegment = { ...trip(1400, 2000), originStopId: "a", destStopId: "b" };
    const route = buildTripRoute(t, pts, stops, [gap]);
    expect(route.coordinates[0]).toEqual([-73.985, 40.71]);
    expect(route.coordinates).not.toContainEqual([A.lon, A.lat]);
    expect(last(route.coordinates)).toEqual([B.lon, B.lat]);
  });
});

describe("rail trips use the official line colour", () => {
  const subwayTrip = (
    startTst: number,
    endTst: number,
    legs: Array<{ lines: string[]; from: string; to: string }>,
  ): TripSegment => ({
    ...trip(startTst, endTst),
    transport: {
      mode: "subway",
      label: "Subway",
      confidence: "high",
      avgSpeedKmh: 15,
      maxSpeedKmh: 30,
      reason: "NYC Subway",
      source: "geo-local",
      transit: {
        system: "nyc-subway",
        legs: legs.map((l) => ({
          lines: l.lines,
          fromStation: l.from,
          toStation: l.to,
          colorHex: "000000",
          textColorHex: "FFFFFF",
        })),
        transfers: [],
        signals: [],
      },
    },
  });

  it("stores official GTFS route colours in the transit pack", async () => {
    const pack = await loadBundledTransitPack();
    const sub = (id: string) => pack.raw.subway.routes.find((r) => r.id === id)!.colorHex;
    expect(sub("7")).toBe("9A38A1");
    expect(sub("1")).toBe("D82233");
    expect(sub("N")).toBe("F6BC26");
    expect(pack.raw.lirr.branches.find((b) => b.id === "lirr-1")!.colorHex).toBe("00985F");
    expect(pack.raw.mnr.branches.find((b) => b.id === "mnr-1")!.colorHex).toBe("009B3A");
  });

  it("colours a 7 train trip with the 7's GTFS colour", async () => {
    const pack = await loadBundledTransitPack();
    const st = (name: string) =>
      pack.raw.subway.complexes.find(
        (x) => x.name === name && x.routes.some((r) => r.startsWith("7")),
      )!;
    const names = ["40 St-Lowery St", "33 St-Rawson St", "Court Sq", "34 St-Hudson Yards"];
    const pts = names.map((n, i) => loc(1000 + i * 310, st(n).lat, st(n).lon));
    const t = subwayTrip(1000, 1930, [
      { lines: ["7"], from: "40 St-Lowery St", to: "34 St-Hudson Yards" },
    ]);
    const route = buildTripRoute(t, pts, [], [], pack);
    expect(route.snapped).toBe(true);
    const coloured = route.pieces.filter((p) => p.color);
    expect(coloured.length).toBeGreaterThan(0);
    for (const p of coloured) expect(p.color).toBe("#9A38A1");
    const fc = buildTripsGeoJson([t], pts, null, [], [], pack);
    const rail = fc.features.filter((f) => f.properties?.railColor);
    expect(rail.length).toBeGreaterThan(0);
    for (const f of rail) {
      expect(f.properties?.lineColor).toBe("#9A38A1");
      expect(f.properties?.id).toBe(t.id);
    }
    // Selected rail trips keep the line colour too.
    const sel = buildTripsGeoJson([t], pts, t.id, [], [], pack);
    for (const f of sel.features.filter((f) => f.properties?.railColor)) {
      expect(f.properties?.lineColor).toBe("#9A38A1");
    }
  });

  it("switches colour per segment when a trip transfers between lines", async () => {
    const pack = await loadBundledTransitPack();
    const st7 = (name: string) =>
      pack.raw.subway.complexes.find(
        (x) => x.name === name && x.routes.some((r) => r.startsWith("7")),
      )!;
    const stN = (name: string) =>
      pack.raw.subway.complexes.find(
        (x) => x.name === name && x.routes.some((r) => r === "N"),
      )!;
    const seq: Array<[number, { lat: number; lon: number }]> = [
      [0, st7("74 St-Broadway")],
      [200, st7("61 St-Woodside")],
      [420, st7("Queensboro Plaza")],
      [700, st7("Grand Central-42 St")],
      [1100, stN("Times Sq-42 St")],
      [1400, stN("34 St-Herald Sq")],
      [1700, stN("14 St-Union Sq")],
    ];
    const pts = seq.map(([dt, c]) => loc(1000 + dt, c.lat, c.lon));
    const t = subwayTrip(1000, 2700, [
      { lines: ["7"], from: "74 St-Broadway", to: "Times Sq-42 St" },
      { lines: ["N"], from: "Times Sq-42 St", to: "14 St-Union Sq" },
    ]);
    const route = buildTripRoute(t, pts, [], [], pack);
    expect(route.snapped).toBe(true);
    const colours = route.pieces.map((p) => p.color).filter(Boolean);
    const runs = colours.filter((c, i) => i === 0 || c !== colours[i - 1]);
    expect(runs[0]).toBe("#9A38A1");
    expect(runs[runs.length - 1]).toBe("#F6BC26");
    expect(new Set(runs).size).toBe(2);
  });

  it("leaves non-rail trips on the theme colours", () => {
    const pts = [
      loc(10, 40.75, -73.95),
      loc(300, 40.752, -73.94),
      loc(600, 40.748, -73.93),
    ];
    const fc = buildTripsGeoJson([trip(10, 600)], pts, null, [], []);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0]!.properties?.railColor).toBe(false);
    expect(fc.features[0]!.properties?.lineColor).not.toBe("#9A38A1");
  });
});

describe("LIRR trips use the branch colour", () => {
  it("colours an LIRR trip with its branch's GTFS colour", async () => {
    const pack = await loadBundledTransitPack();
    const branch = pack.raw.lirr.branches.find((b) => b.id === "lirr-1")!;
    const byId = new Map(pack.raw.lirr.stations.map((s) => [s.id, s]));
    const sts = branch.stations.map((id) => byId.get(id)).filter((s) => s != null);
    const pick = [1, 2, 3, 4].map((i) => sts[i]!).filter(Boolean);
    expect(pick.length).toBe(4);
    const pts = pick.map((s, i) => loc(1000 + i * 400, s.lat, s.lon));
    const t: TripSegment = {
      ...trip(1000, 2200),
      transport: {
        mode: "train",
        label: "Train",
        confidence: "high",
        avgSpeedKmh: 50,
        maxSpeedKmh: 80,
        reason: "LIRR",
        source: "geo-local",
        transit: {
          system: "lirr",
          legs: [
            {
              lines: ["Babylon Branch"],
              fromStation: pick[0]!.name,
              toStation: pick[3]!.name,
              colorHex: "000000",
              textColorHex: "FFFFFF",
            },
          ],
          transfers: [],
          signals: [],
        },
      },
    };
    const route = buildTripRoute(t, pts, [], [], pack);
    const colours = [...new Set(route.pieces.map((p) => p.color).filter(Boolean))];
        expect(route.snapped).toBe(true);
    expect(colours).toContain("#00985F");
  });
});
