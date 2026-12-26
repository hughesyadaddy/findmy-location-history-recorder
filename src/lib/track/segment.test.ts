import { describe, expect, it } from "vitest";
import type { RecorderLocation } from "@/types/contracts";
import { SIGNAL_GAP_S, STOP_MIN_DURATION_S } from "./constants";
import { filterLocations } from "./filter";
import {
  segmentFilteredPoints,
  segmentLocations,
  tripPolylineCoordinates,
} from "./segment";

function loc(
  tst: number,
  lat: number,
  lon: number,
  acc = 20,
): RecorderLocation {
  return {
    tst,
    lat,
    lon,
    username: "u",
    device: "d",
    topic: "t",
    acc,
  };
}

describe("2-point travel debounce / stationary drift", () => {
  it("collapses 65–100 m GPS drift into a single long stop", () => {
    const start = 1_700_000_000;
    const interval = 120;
    const points: RecorderLocation[] = [];
    const baseLat = 30.0;
    const baseLon = -97.0;
    for (let i = 0; i <= STOP_MIN_DURATION_S / interval + 5; i++) {
      const jitterM = 65 + (i % 3) * 10;
      const lat = baseLat + jitterM / 111_000;
      const lon = baseLon;
      points.push(loc(start + i * interval, lat, lon));
    }
    const { stops, trips } = segmentLocations(points);
    expect(trips).toHaveLength(0);
    expect(stops).toHaveLength(1);
    expect(stops[0].pointCount).toBeGreaterThan(3);
  });
});

describe("trip polylines", () => {
  it("exposes only simplified endpoints on pointTsts (no per-breadcrumb markers)", () => {
    const t0 = 1_700_000_000;
    const points: RecorderLocation[] = [
      loc(t0, 30.0, -97.0),
      loc(t0 + STOP_MIN_DURATION_S, 30.0, -97.0),
      loc(t0 + STOP_MIN_DURATION_S + 300, 30.002, -97.0),
      loc(t0 + STOP_MIN_DURATION_S + 600, 30.004, -97.0),
      loc(t0 + STOP_MIN_DURATION_S + 900, 30.006, -97.0),
      loc(t0 + STOP_MIN_DURATION_S + 1200, 30.008, -97.0),
      loc(t0 + STOP_MIN_DURATION_S + STOP_MIN_DURATION_S, 30.008, -97.0),
    ];
    const filtered = filterLocations(points);
    const { trips } = segmentFilteredPoints(filtered);
    expect(trips.length).toBeGreaterThanOrEqual(1);
    const trip = trips[0];
    expect(trip.pointTsts.length).toBeGreaterThanOrEqual(2);
    expect(trip.pointTsts.length).toBeLessThan(filtered.length);
    const line = tripPolylineCoordinates(trip, filtered);
    expect(line.length).toBe(trip.pointTsts.length);
    expect(line.length).toBeGreaterThanOrEqual(2);
  });
});

describe("minimum stop duration", () => {
  it("emits a stop when dwell equals STOP_MIN_DURATION_S", () => {
    const start = 1_700_000_000;
    const points: RecorderLocation[] = [];
    const end = start + STOP_MIN_DURATION_S;
    for (let t = start; t <= end; t += 300) {
      points.push(loc(t, 30.5, -97.5));
    }
    if (points.at(-1)!.tst < end) {
      points.push(loc(end, 30.5, -97.5));
    }
    const { stops } = segmentLocations(points);
    expect(stops).toHaveLength(1);
  });
});

describe("signal gaps", () => {
  it("keeps 60-minute heartbeat pings as one continuous stop", () => {
    const start = 1_700_000_000;
    const heartbeat = 60 * 60;
    const points: RecorderLocation[] = [];
    for (let h = 0; h < 5; h++) {
      points.push(loc(start + h * heartbeat, 30.0, -97.0));
    }
    const { stops, gaps } = segmentLocations(points);
    expect(gaps).toHaveLength(0);
    expect(stops).toHaveLength(1);
    expect(stops[0]!.leaveTst - stops[0]!.arriveTst).toBeLessThan(
      5 * heartbeat + 1,
    );
  });

  it("emits a gap for 90 minutes between different places without inflating stop", () => {
    const t0 = 1_700_000_000;
    const gapS = 90 * 60;
    const points: RecorderLocation[] = [
      loc(t0, 30, -97),
      loc(t0 + STOP_MIN_DURATION_S, 30, -97),
      loc(t0 + STOP_MIN_DURATION_S + gapS, 30.2, -97.2),
      loc(t0 + STOP_MIN_DURATION_S + gapS + STOP_MIN_DURATION_S, 30.2, -97.2),
    ];
    const { stops, gaps } = segmentLocations(points);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.durationS).toBeGreaterThanOrEqual(SIGNAL_GAP_S);
    expect(gaps[0]!.movedM).toBeGreaterThan(50);
    expect(stops[0]!.leaveTst).toBeLessThanOrEqual(t0 + STOP_MIN_DURATION_S + 300);
    expect(stops[1]!.arriveTst).toBeGreaterThanOrEqual(
      t0 + STOP_MIN_DURATION_S + gapS,
    );
  });

  it("splits same-spot reappearance into two stops with a gap", () => {
    const t0 = 1_700_000_000;
    const gapS = 90 * 60;
    const points: RecorderLocation[] = [
      loc(t0, 30, -97),
      loc(t0 + STOP_MIN_DURATION_S, 30, -97),
      loc(t0 + STOP_MIN_DURATION_S + gapS, 30, -97),
      loc(t0 + STOP_MIN_DURATION_S + gapS + STOP_MIN_DURATION_S, 30, -97),
    ];
    const { stops, gaps } = segmentLocations(points);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.movedM).toBeLessThanOrEqual(50);
    expect(stops).toHaveLength(2);
    const unaccounted =
      gaps[0]!.durationS +
      (stops[1]!.arriveTst - stops[0]!.leaveTst) -
      (stops[1]!.leaveTst - stops[1]!.arriveTst);
    expect(unaccounted).toBeGreaterThanOrEqual(SIGNAL_GAP_S);
  });

  it("appends an ongoing trailing gap when viewing today", () => {
    const t0 = 1_700_000_000;
    const nowTst = t0 + STOP_MIN_DURATION_S + 100 * 60;
    const points: RecorderLocation[] = [
      loc(t0, 30, -97),
      loc(t0 + STOP_MIN_DURATION_S, 30, -97),
    ];
    const { gaps } = segmentFilteredPoints(filterLocations(points), {
      nowTst,
      rangeIncludesNow: true,
    });
    expect(gaps.some((g) => g.ongoing)).toBe(true);
    const ongoing = gaps.find((g) => g.ongoing)!;
    expect(ongoing.durationS).toBeGreaterThanOrEqual(SIGNAL_GAP_S);
    expect(ongoing.endTst).toBe(nowTst);
  });

  it("ends travel before a long offline gap", () => {
    const t0 = 1_700_000_000;
    const points: RecorderLocation[] = [
      loc(t0, 30, -97),
      loc(t0 + STOP_MIN_DURATION_S, 30, -97),
      loc(t0 + STOP_MIN_DURATION_S + 400, 30.01, -97),
      loc(t0 + STOP_MIN_DURATION_S + 90 * 60, 30.5, -97),
    ];
    const { gaps, trips } = segmentLocations(points);
    expect(gaps.length).toBeGreaterThanOrEqual(1);
    for (const trip of trips) {
      const span = trip.endTst - trip.startTst;
      expect(span).toBeLessThan(4000);
    }
  });
});
describe("zero trip/stop overlap & sliding-window stop detection", () => {
  it("ends a trip at the arrival fix so trip.endTst never overlaps the next stop", () => {
    const t0 = 1_798_180_000;
    const points: RecorderLocation[] = [
      loc(t0, 40.74, -73.92, 10),
      loc(t0 + 900, 40.74, -73.92, 10),
      loc(t0 + 1020, 40.745, -73.92, 10),
      loc(t0 + 1140, 40.752, -73.92, 10),
      loc(t0 + 1260, 40.760, -73.92, 10), // arrival at destination
      loc(t0 + 4920, 40.760, -73.92, 10), // 61 min later stationary heartbeat
    ];
    const { stops, trips } = segmentLocations(points);
    expect(stops).toHaveLength(2);
    expect(trips).toHaveLength(1);
    expect(trips[0]!.endTst).toBe(t0 + 1260);
    expect(stops[1]!.arriveTst).toBe(t0 + 1260);
    expect(trips[0]!.endTst).toBeLessThanOrEqual(stops[1]!.arriveTst);
  });

  it("detects a 2-fix 60-minute stay even when it falls across an odd pair boundary", () => {
    const t0 = 1_798_180_000;
    const points: RecorderLocation[] = [
      loc(t0, 40.740, -73.920, 10),
      loc(t0 + 1000, 40.740, -73.920, 10),
      loc(t0 + 1120, 40.745, -73.920, 10), // out 1
      loc(t0 + 1240, 40.752, -73.920, 10), // out 2
      loc(t0 + 1360, 40.758, -73.920, 10), // odd index before destination
      loc(t0 + 1500, 40.766, -73.920, 10), // arrive at Place A
      loc(t0 + 5100, 40.766, -73.920, 10), // 60 min later still at Place A
      loc(t0 + 5300, 40.755, -73.920, 10), // heading back 1
      loc(t0 + 5400, 40.748, -73.920, 10), // heading back 2
      loc(t0 + 5500, 40.740, -73.920, 10), // arrive back at Home
      loc(t0 + 9100, 40.740, -73.920, 10), // 60 min later at Home
    ];
    const { stops, trips } = segmentLocations(points);
    expect(stops).toHaveLength(3);
    expect(stops[1]!.arriveTst).toBe(t0 + 1500);
    expect(stops[1]!.leaveTst).toBe(t0 + 5100);
    expect(trips).toHaveLength(2);
    for (const t of trips) {
      for (const s of stops) {
        expect(t.endTst <= s.arriveTst || t.startTst >= s.leaveTst).toBe(true);
      }
    }
  });
});
