import { describe, expect, it } from "vitest";
import type { RecorderLocation } from "@/types/contracts";
import { analyzeTrack } from "./hotspots";
import { segmentFilteredPoints } from "./segment";
import { filterLocations } from "./filter";
import {
  adjacentStopsForTrip,
  formatTravelRouteLabel,
  formatGeoEvidenceCue,
} from "@/components/history/travelBubbleUtils";

// Anonymized offsets (metres east/north) from real recorder traces.
const BASE_LAT = 40.7;
const BASE_LON = -73.95;
const T0 = 1_790_000_000;

function pt(dt: number, dx: number, dy: number, acc = 10): RecorderLocation {
  return {
    tst: T0 + dt,
    lat: BASE_LAT + dy / 110_540,
    lon: BASE_LON + dx / (111_320 * Math.cos((BASE_LAT * Math.PI) / 180)),
    acc,
    username: "u",
    device: "d",
    topic: "t",
  };
}

type Row = [number, number, number, number];

// Person A, evening to next afternoon: evening stop, trip home, short arrival,
// three identical overnight fixes ~350 m away, back home. Plus next-day points.
const OVERNIGHT: Row[] = [
  [8693, 199, 113, 24],
  [9003, 2198, -300, 58],
  [9314, 4841, -825, 36],
  [9624, 6577, -1173, 23],
  [9934, 6463, -1685, 8],
  [10245, 5187, -2357, 37],
  [10555, 4167, -2661, 10],
  [10866, 4080, -2653, 12],
  [14591, 4099, -2660, 12],
  [15833, 4291, -2598, 68],
  [16143, 6564, -1629, 10],
  [16764, 7088, -1268, 16],
  [17385, 6696, -1547, 10],
  [17696, 6262, -1810, 36],
  [18006, 6283, -1723, 8],
  [21111, 6409, -1404, 8],
  [24837, 6409, -1404, 8],
  [28562, 6409, -1404, 8],
  [31666, 6283, -1723, 8],
  [35392, 6283, -1723, 8],
  [39134, 6281, -1725, 10],
  [42893, 6283, -1723, 8],
  [46800, 6281, -1725, 7],
  [50604, 6283, -1723, 8],
  [54330, 6281, -1725, 7],
  [58055, 6283, -1723, 8],
  [61781, 6283, -1723, 8],
  [65304, 6581, -1169, 18],
  [65615, 6302, -1122, 29],
  [65925, 6014, -1075, 62],
];

const rows = (r: Row[]) => r.map(([dt, dx, dy, acc]) => pt(dt, dx, dy, acc));

describe("drift collapse (post-segmentation)", () => {
  it("overnight offset after a short arrival becomes one home stop; evening stop and leg kept", () => {
    const pts = rows(OVERNIGHT);
    const raw = segmentFilteredPoints(filterLocations(pts));
    // Fixed sliding-window segmenter never overlaps trips and stops
    for (const t of raw.trips) {
      for (const s of raw.stops) {
        expect(t.endTst <= s.arriveTst || t.startTst >= s.leaveTst).toBe(true);
      }
    }

    const a = analyzeTrack(pts, pts, { nowTst: T0 + 70000 });
    const overnight = a.trips.filter((t) => t.startTst >= T0 + 18006 && t.startTst < T0 + 61781);
    expect(overnight).toHaveLength(0);

    const evening = a.stops.find((s) => s.arriveTst === T0 + 10555);
    expect(evening).toBeDefined();
    expect(evening!.leaveTst).toBe(T0 + 14591);

    const leg = a.trips.find((t) => t.startTst === T0 + 15833);
    expect(leg).toBeDefined();
    expect(leg!.endTst).toBe(T0 + 17696);
    expect(leg!.transport?.mode).not.toBe("walk");

    const home = a.stops.find((s) => s.arriveTst === T0 + 17696);
    expect(home).toBeDefined();
    expect(home!.leaveTst).toBeGreaterThanOrEqual(T0 + 61781);
    // centre stays at home, not pulled toward the offset fixes
    const homePt = pt(18006, 6283, -1723);
    const d = Math.hypot(
      (home!.lon - homePt.lon) * 111_320 * Math.cos((BASE_LAT * Math.PI) / 180),
      (home!.lat - homePt.lat) * 110_540,
    );
    expect(d).toBeLessThan(30);

    // leg home ends at the Home stop
    const { prev, next } = adjacentStopsForTrip(leg!, a.stops);
    expect(prev?.id).toBe(evening!.id);
    expect(next?.id).toBe(home!.id);
    expect(formatTravelRouteLabel("Evening", "Home")).toBe("Evening → Home");
  });

  it("does not change trip boundaries or distances of kept trips", () => {
    const pts = rows(OVERNIGHT);
    const raw = segmentFilteredPoints(filterLocations(pts));
    const a = analyzeTrack(pts, pts, { nowTst: T0 + 70000 });
    for (const t of a.trips) {
      const r = raw.trips.find((x) => x.id === t.id);
      expect(r).toBeDefined();
      expect(t.startTst).toBe(r!.startTst);
      expect(t.endTst).toBe(r!.endTst);
      expect(t.distanceM).toBe(r!.distanceM);
    }
  });

  it("keeps a real short out-and-back walk (~0.4 mi, ~4 km/h)", () => {
    const pts = [
      pt(0, 0, 0),
      pt(2400, 10, 5),
      pt(4800, 0, 0),
      pt(5100, 300, 250, 28),
      pt(5400, 200, 150, 16),
      pt(5760, 40, 30, 14),
      pt(6060, 0, 0, 11),
      pt(9600, 0, 0),
      pt(13200, 0, 0),
    ];
    const raw = segmentFilteredPoints(filterLocations(pts));
    const a = analyzeTrack(pts, pts, { nowTst: T0 + 14000 });
    expect(a.trips.length).toBe(raw.trips.length);
  });

  it("never collapses a slow trip that ends somewhere else before a gap", () => {
    const pts = [
      pt(0, 0, 0),
      pt(3600, 0, 0),
      pt(7200, 0, 0),
      pt(8100, 300, 240, 18),
      pt(8760, 500, 380, 14),
      // long gap, then back at the origin
      pt(8760 + 6 * 3600, 0, 0),
      pt(8760 + 7 * 3600, 0, 0),
      pt(8760 + 8 * 3600, 0, 0),
    ];
    const raw = segmentFilteredPoints(filterLocations(pts));
    const a = analyzeTrack(pts, pts, { nowTst: T0 + 8760 + 9 * 3600 });
    expect(a.trips.length).toBe(raw.trips.length);
  });

  it("does not collapse an excursion with a fast good-accuracy segment", () => {
    const pts = [
      pt(0, 0, 0),
      pt(3600, 0, 0),
      pt(7200, 0, 0),
      pt(7500, 200, 150),
      pt(7800, 900, 700), pt(8100, 880, 690),
      pt(8400, 200, 150),
      pt(12600, 0, 0),
    ];
    const raw = segmentFilteredPoints(filterLocations(pts));
    const a = analyzeTrack(pts, pts, { nowTst: T0 + 13000 });
    expect(a.trips.length).toBe(raw.trips.length);
  });

  it("does not restore a short stay unless a drift excursion follows it", () => {
    const pts = [
      pt(0, 0, 0),
      pt(3600, 0, 0),
      pt(7200, 0, 0),
      pt(7800, 1200, 0),
      pt(8100, 1500, 0),
      pt(8400, 1500, 0),
      pt(8700, 1500, 0),
      pt(9000, 3000, 0),
      pt(9300, 4500, 0),
      pt(12900, 4500, 0),
    ];
    const raw = segmentFilteredPoints(filterLocations(pts));
    const a = analyzeTrack(pts, pts, { nowTst: T0 + 13000 });
    expect(a.stops.length).toBe(raw.stops.length);
    expect(a.trips.length).toBe(raw.trips.length);
  });
});

describe("walking guard and chip wording", () => {
  it("mixed fast/slow leg is not Walking", () => {
    const pts = rows(OVERNIGHT);
    const a = analyzeTrack(pts, pts, { nowTst: T0 + 70000 });
    const leg = a.trips.find((t) => t.startTst === T0 + 15833)!;
    expect(leg.transport?.mode).not.toBe("walk");
  });

  it("rewrites legacy chip strings", () => {
    expect(
      formatGeoEvidenceCue({
        mode: "walk",
        label: "Walking",
        confidence: "high",
        avgSpeedKmh: 1,
        maxSpeedKmh: 2,
        reason: "Slow travel on walk/bike path",
      }),
    ).toBe("Slow pace near a walking or bike path");
  });
});

describe("drift collapse: extra real patterns", () => {
  const stay = (from: number, to: number, dx: number, dy: number, step = 3600) => {
    const out: RecorderLocation[] = [];
    for (let t = from; t <= to; t += step) out.push(pt(t, dx, dy));
    return out;
  };

  it("folds a stationary arrival stay emitted as a trip into the destination stop", () => {
    const pts = [
      ...stay(0, 3 * 3600, 0, 0),
      pt(3 * 3600 + 600, 1500, 0),
      pt(3 * 3600 + 1200, 6000, 2000),
      pt(3 * 3600 + 1800, 9000, 3000),
      ...stay(4 * 3600 + 600, 8 * 3600, 9050, 3010),
      ...stay(9 * 3600, 12 * 3600, 9040, 3000),
    ];
    const raw = segmentFilteredPoints(filterLocations(pts));
    const a = analyzeTrack(pts, pts, { nowTst: T0 + 13 * 3600 });
    expect(a.trips.length).toBeLessThanOrEqual(raw.trips.length);
    // the long drive is kept unchanged
    const drive = a.trips.find((t) => t.distanceM > 5000);
    expect(drive).toBeDefined();
    const rawDrive = raw.trips.find((t) => t.id === drive!.id);
    expect(drive!.distanceM).toBe(rawDrive!.distanceM);
  });

  it("keeps a slow out-and-back outing that goes ~750 m away and returns", () => {
    const pts = [
      pt(0, 0, 0, 12),
      pt(3725, 0, 0, 12),
      pt(7450, 0, 0, 12),
      pt(11176, 0, 0, 12),
      pt(13659, -122, 34, 29),
      pt(13970, -265, -336, 24),
      pt(14280, -312, -667, 4),
      pt(14590, -141, -741, 33),
      pt(15522, -175, -365, 19),
      pt(15832, 7, -12, 12),
      pt(16764, -35, -43, 16),
      pt(20489, -35, -43, 12),
      pt(22352, 7, -2, 14),
      pt(26077, 0, 0, 9),
      pt(29803, 0, 0, 8),
    ];
    const raw = segmentFilteredPoints(filterLocations(pts));
    const a = analyzeTrack(pts, pts, { nowTst: T0 + 30000 });
    expect(raw.trips.length).toBeGreaterThan(0);
    expect(a.trips.map((t) => t.id)).toEqual(raw.trips.map((t) => t.id));
  });
  });
