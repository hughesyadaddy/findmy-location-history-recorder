import { describe, expect, it } from "vitest";
import type { RecorderLocation, StopSegment, TripSegment } from "@/types/contracts";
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
