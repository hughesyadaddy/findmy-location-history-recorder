import { describe, expect, it } from "vitest";
import type { RecorderLocation, TripSegment } from "@/types/contracts";
import { STOP_MIN_DURATION_S } from "./constants";
import { analyzeTrack } from "./hotspots";
import { segmentFilteredPoints } from "./segment";
import { filterLocations } from "./filter";
import {
  collectTripPoints,
  formatTripDistance,
  formatTripSpeedMph,
  inferTransportMode,
} from "./transportMode";

const BASE_TST = 1_700_000_000;

function loc(
  tst: number,
  lat: number,
  lon: number,
  extra: Partial<RecorderLocation> = {},
): RecorderLocation {
  return {
    tst,
    lat,
    lon,
    username: "u",
    device: "d",
    topic: "t",
    acc: 18,
    ...extra,
  };
}

function trip(
  startTst: number,
  endTst: number,
  distanceM: number,
  pointTsts: number[],
): TripSegment {
  return {
    kind: "trip",
    id: `trip-${startTst}`,
    startTst,
    endTst,
    distanceM,
    pointTsts,
  };
}

/** ~5.8 km urban corridor (synthetic, not a real address). */
const NYC_LAT = 40.72;
const NYC_LON = -74.0;
const KM_5_8_M = 5800;
const DEG_PER_M_LAT = 1 / 111_000;

describe("formatTripDistance", () => {
  it("formats short hops in feet and longer trips in miles", () => {
    expect(formatTripDistance(250)).toBe("820 ft");
    expect(formatTripDistance(299)).toBe("981 ft");
    expect(formatTripDistance(300)).toBe("0.2 mi");
    expect(formatTripDistance(1609)).toMatch(/1(\.0)? mi/);
    expect(formatTripDistance(5790)).toBe("3.6 mi");
    expect(formatTripDistance(228_500)).toBe("142 mi");
  });
});

describe("formatTripSpeedMph", () => {
  it("converts km/h to mph labels", () => {
    expect(formatTripSpeedMph(29)).toBe("18 mph");
    expect(formatTripSpeedMph(0)).toBe("0 mph");
  });
});

describe("inferTransportMode — NYC subway vs driving", () => {
  it("never kinematically labels sparse gaps as subway (downgrades to car/transit)", () => {
    const start = BASE_TST;
    const end = start + 35 * 60;
    const midLat = NYC_LAT + (KM_5_8_M * 0.5 * DEG_PER_M_LAT);
    const endLat = NYC_LAT + KM_5_8_M * DEG_PER_M_LAT;
    const points = [
      loc(start, NYC_LAT, NYC_LON, { acc: 25 }),
      loc(start + 20 * 60, midLat, NYC_LON + 0.02, { acc: 85 }),
      loc(end, endLat, NYC_LON + 0.04, { acc: 72 }),
    ];
    const seg = trip(start, end, KM_5_8_M, points.map((p) => p.tst));
    const inference = inferTransportMode(seg, points);
    expect(inference.mode).not.toBe("subway");
    expect(["car", "transit"]).toContain(inference.mode);
    expect(inference.reason.toLowerCase()).toMatch(/gap|transit|road/);
  });

  it("classifies steady high-accuracy surface fixes as Driving", () => {
    const start = BASE_TST;
    const interval = 3 * 60;
    const steps = 8;
    const end = start + interval * steps;
    const points: RecorderLocation[] = [];
    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const lateral = Math.sin(frac * Math.PI * 2) * 0.002;
      points.push(
        loc(
          start + i * interval,
          NYC_LAT + frac * KM_5_8_M * DEG_PER_M_LAT,
          NYC_LON + frac * 0.04 + lateral,
          { acc: 12 + (i % 3) },
        ),
      );
    }
    const seg = trip(start, end, KM_5_8_M, [
      points[0]!.tst,
      points[points.length - 1]!.tst,
    ]);
    const inference = inferTransportMode(seg, points);
    expect(inference.mode).toBe("car");
    expect(inference.label).toBe("Driving");
    expect(inference.confidence).toBe("high");
  });
});

describe("inferTransportMode — mode families", () => {
  it("detects walking", () => {
    const start = BASE_TST;
    const end = start + 12 * 60;
    const points = [
      loc(start, 30, -97),
      loc(start + 6 * 60, 30.0004, -97),
      loc(end, 30.0008, -97),
    ];
    const seg = trip(start, end, 350, points.map((p) => p.tst));
    const inference = inferTransportMode(seg, points);
    expect(inference.mode).toBe("walk");
    expect(inference.avgSpeedKmh).toBeLessThan(9);
  });

  it("classifies slow urban road speeds as driving rather than guessing cycling", () => {
    const start = BASE_TST;
    const end = start + 40 * 60;
    const points: RecorderLocation[] = [];
    for (let i = 0; i <= 10; i++) {
      points.push(
        loc(
          start + i * 4 * 60,
          30 + i * 0.0012,
          -97,
          { acc: 15 },
        ),
      );
    }
    const seg = trip(start, end, 12_000, [
      points[0]!.tst,
      points[points.length - 1]!.tst,
    ]);
    const inference = inferTransportMode(seg, points);
    expect(inference.mode).toBe("car");
    expect(inference.label).toBe("Driving");
  });

  it("detects highway driving", () => {
    const start = BASE_TST;
    const end = start + 45 * 60;
    const points: RecorderLocation[] = [];
    for (let i = 0; i <= 9; i++) {
      points.push(
        loc(
          start + i * 5 * 60,
          30 + i * 0.045,
          -97,
          { acc: 10 },
        ),
      );
    }
    const seg = trip(start, end, 45_000, points.map((p) => p.tst));
    const inference = inferTransportMode(seg, points);
    expect(inference.mode).toBe("car");
    expect(inference.avgSpeedKmh).toBeGreaterThan(50);
  });

  it("detects commuter train", () => {
    const start = BASE_TST;
    const end = start + 22 * 60;
    const points = [
      loc(start, 41.5, -87.6, { acc: 20 }),
      loc(start + 11 * 60, 41.8, -87.4, { acc: 22 }),
      loc(end, 42.05, -87.2, { acc: 18 }),
    ];
    const seg = trip(start, end, 62_000, points.map((p) => p.tst));
    const inference = inferTransportMode(seg, points);
    expect(inference.mode).toBe("train");
    expect(inference.label).toBe("Train");
  });

  it("detects flight from speed and altitude", () => {
    const start = BASE_TST;
    const end = start + 90 * 60;
    const points = [
      loc(start, 40.6, -73.8, { acc: 30, alt: 50 }),
      loc(start + 45 * 60, 39.5, -75.2, { acc: 40, alt: 8500, vel: 55 }),
      loc(end, 38.0, -77.0, { acc: 35, alt: 9200, vel: 58 }),
    ];
    const seg = trip(start, end, 380_000, points.map((p) => p.tst));
    const inference = inferTransportMode(seg, points);
    expect(inference.mode).toBe("plane");
    expect(inference.label).toBe("Flight");
    expect(inference.confidence).toBe("high");
  });
});

describe("inferTransportMode — edge cases", () => {
  it("handles two-point trips without throwing", () => {
    const start = BASE_TST;
    const end = start + 600;
    const points = [loc(start, 30, -97), loc(end, 30.01, -97)];
    const seg = trip(start, end, 1100, [start, end]);
    const inference = inferTransportMode(seg, points);
    expect(inference.mode).toBeDefined();
    expect(inference.maxSpeedKmh).toBeGreaterThan(0);
  });

  it("ignores single-segment teleport glitches for max speed", () => {
    const start = BASE_TST;
    const points = [
      loc(start, 30, -97),
      loc(start + 60, 30.5, -97),
      loc(start + 120, 30.5001, -97),
    ];
    const seg = trip(start, start + 120, 55_000, points.map((p) => p.tst));
    const inference = inferTransportMode(seg, points);
    expect(inference.maxSpeedKmh).toBeLessThan(280);
  });

  it("uses zero-duration safety via duration floor", () => {
    const tst = BASE_TST;
    const points = [loc(tst, 30, -97)];
    const seg = trip(tst, tst, 0, [tst]);
    const inference = inferTransportMode(seg, points);
    expect(inference.avgSpeedKmh).toBe(0);
    expect(inference.reason.length).toBeGreaterThan(0);
  });

  it("works when acc, alt, and vel are missing", () => {
    const start = BASE_TST;
    const end = start + 30 * 60;
    const points = [
      { tst: start, lat: 30, lon: -97, username: "u", device: "d", topic: "t" },
      { tst: end, lat: 30.1, lon: -97, username: "u", device: "d", topic: "t" },
    ];
    const seg = trip(start, end, 11_000, [start, end]);
    expect(() => inferTransportMode(seg, points)).not.toThrow();
  });
});

describe("collectTripPoints", () => {
  it("merges pointTsts anchors with in-range fixes", () => {
    const filtered = [
      loc(100, 30, -97),
      loc(200, 30.001, -97),
      loc(300, 30.002, -97),
      loc(400, 30.1, -97),
    ];
    const seg = trip(100, 300, 500, [100, 300]);
    const pts = collectTripPoints(seg, filtered);
    expect(pts.map((p) => p.tst)).toEqual([100, 200, 300]);
  });
});

describe("analyzeTrack transport enrichment", () => {
  it("populates durationS and transport on each trip", () => {
    const t0 = BASE_TST;
    const dwell = STOP_MIN_DURATION_S;
    const travelStart = t0 + dwell + 60;
    const locations: RecorderLocation[] = [
      loc(t0, 30, -97),
      loc(t0 + dwell, 30, -97),
      loc(travelStart, 30, -97),
      loc(travelStart + 5 * 60, 30.02, -97),
      loc(travelStart + 10 * 60, 30.04, -97),
      loc(travelStart + 15 * 60, 30.06, -97),
      loc(travelStart + 20 * 60, 30.08, -97),
      loc(travelStart + 25 * 60 + dwell, 30.08, -97),
    ];
    const analysis = analyzeTrack(locations, locations);
    expect(analysis.trips.length).toBeGreaterThanOrEqual(1);
    for (const tripSeg of analysis.trips) {
      expect(tripSeg.durationS).toBeGreaterThan(0);
      expect(tripSeg.transport).toBeDefined();
      expect(tripSeg.transport!.label.length).toBeGreaterThan(0);
      expect(["high", "medium", "low"]).toContain(tripSeg.transport!.confidence);
    }
  });

  it("matches segmenter output without changing trip boundaries", () => {
    const t0 = BASE_TST;
    const points: RecorderLocation[] = [
      loc(t0, NYC_LAT, NYC_LON),
      loc(t0 + STOP_MIN_DURATION_S, NYC_LAT, NYC_LON),
      loc(t0 + STOP_MIN_DURATION_S + 400, NYC_LAT + 0.01 * DEG_PER_M_LAT * 1000, NYC_LON),
      loc(t0 + STOP_MIN_DURATION_S + 800, NYC_LAT + 0.02 * DEG_PER_M_LAT * 1000, NYC_LON),
      loc(t0 + STOP_MIN_DURATION_S + 1200, NYC_LAT + 0.03 * DEG_PER_M_LAT * 1000, NYC_LON),
      loc(t0 + STOP_MIN_DURATION_S + 1600, NYC_LAT + 0.03 * DEG_PER_M_LAT * 1000, NYC_LON),
    ];
    const filtered = filterLocations(points);
    const { trips: raw } = segmentFilteredPoints(filtered);
    const enriched = analyzeTrack(points, points);
    expect(enriched.trips.length).toBe(raw.length);
    for (let i = 0; i < raw.length; i++) {
      expect(enriched.trips[i]!.id).toBe(raw[i]!.id);
      expect(enriched.trips[i]!.startTst).toBe(raw[i]!.startTst);
      expect(enriched.trips[i]!.endTst).toBe(raw[i]!.endTst);
      expect(enriched.trips[i]!.distanceM).toBe(raw[i]!.distanceM);
    }
  });
});

describe("inferTransportMode — kinematic subway hard gate", () => {
  it("never returns subway even without suppressSubwayHeuristic", () => {
    const start = BASE_TST;
    const end = start + 35 * 60;
    const points = [
      loc(start, 34.05, -118.25, { acc: 70 }),
      loc(start + 18 * 60, 34.06, -118.23, { acc: 90 }),
      loc(end, 34.07, -118.21, { acc: 85 }),
    ];
    const seg = trip(start, end, 5200, points.map((p) => p.tst));
    for (const suppress of [undefined, false, true]) {
      const inference = inferTransportMode(
        seg,
        points,
        suppress === undefined ? undefined : { suppressSubwayHeuristic: suppress },
      );
      expect(inference.mode).not.toBe("subway");
    }
  });

  it("suppresses kinematic subway when inside NYC pack coverage", () => {
    const t0 = BASE_TST;
    const points: RecorderLocation[] = [
      loc(t0, NYC_LAT, NYC_LON, { acc: 55 }),
      loc(t0 + 6 * 60, NYC_LAT + 0.004, NYC_LON, { acc: 60 }),
      loc(t0 + 14 * 60, NYC_LAT + 0.012, NYC_LON, { acc: 58 }),
    ];
    const seg: TripSegment = {
      kind: "trip",
      id: "trip-nyc",
      startTst: t0,
      endTst: t0 + 14 * 60,
      distanceM: 2500,
      pointTsts: points.map((p) => p.tst),
      durationS: 14 * 60,
    };
    const suppressed = inferTransportMode(seg, points, {
      suppressSubwayHeuristic: true,
    });
    expect(suppressed.mode).not.toBe("subway");
  });
});