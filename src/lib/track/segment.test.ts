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

  it("captures a sparse-fix stay (>=3 min observed followed by a long quiet window nearby)", () => {
    const t0 = 1_798_200_000;
    const points: RecorderLocation[] = [
      loc(t0, 40.700, -73.950, 10),
      loc(t0 + 1800, 40.700, -73.950, 10), // Home
      loc(t0 + 2100, 40.715, -73.950, 10), // en route
      loc(t0 + 2700, 40.735, -73.950, 10), // arrive destination
      loc(t0 + 2760, 40.7352, -73.9501, 10),
      loc(t0 + 3085, 40.7351, -73.9502, 10), // 6.4 min observed
      loc(t0 + 5110, 40.7330, -73.9500, 10), // 33.7 min later, ~230 m away leaving
      loc(t0 + 5600, 40.715, -73.950, 10), // heading home
      loc(t0 + 6100, 40.700, -73.950, 10), // back Home
      loc(t0 + 7900, 40.700, -73.950, 10),
    ];
    const { stops, trips } = segmentLocations(points);
    expect(stops).toHaveLength(3);
    expect(stops[1]!.arriveTst).toBe(t0 + 2700);
    expect(stops[1]!.leaveTst).toBe(t0 + 3085);
    expect(trips).toHaveLength(2);
  });

  it("keeps a commute as one continuous trip across a brief non-stop pause", () => {
    const t0 = 1_798_220_000;
    const points: RecorderLocation[] = [
      loc(t0, 40.700, -73.950, 10),
      loc(t0 + 1800, 40.700, -73.950, 10), // Stop 1
      loc(t0 + 2000, 40.715, -73.950, 10),
      loc(t0 + 2200, 40.725, -73.950, 10), // 1-min red light / transfer pause
      loc(t0 + 2260, 40.7251, -73.950, 10),
      loc(t0 + 2500, 40.740, -73.950, 10),
      loc(t0 + 2800, 40.755, -73.950, 10), // Stop 2
      loc(t0 + 4600, 40.755, -73.950, 10),
    ];
    const { stops, trips } = segmentLocations(points);
    expect(stops).toHaveLength(2);
    expect(trips).toHaveLength(1);
    expect(trips[0]!.startTst).toBe(t0 + 2000);
    expect(trips[0]!.endTst).toBe(t0 + 2800);
  });
});

describe("brief turnaround and errand stops", () => {
  // ~1 km north per 0.009 degrees latitude.
  const HOME = { lat: 40.7, lon: -73.95 };
  const north = (km: number, eastKm = 0) => ({
    lat: HOME.lat + km * 0.009,
    lon: HOME.lon + eastKm * 0.0118,
  });
  const at = (tst: number, p: { lat: number; lon: number }) =>
    loc(tst, p.lat, p.lon, 10);

  it("splits a Home -> Home loop at a sparse 10-minute turnaround stop", () => {
    const t0 = 1_798_300_000;
    const points: RecorderLocation[] = [
      at(t0, HOME),
      at(t0 + 1800, HOME), // home stop
      at(t0 + 1860, north(0.2)),
      at(t0 + 2000, north(1.2)),
      at(t0 + 2250, north(4.0)),
      at(t0 + 2760, north(7.0)), // arrives at far end
      at(t0 + 2760 + 636, north(7.0, 0.75)), // 10.6 min later, ~750 m away, slow
      at(t0 + 2760 + 636 + 574, north(2.0)), // driving back
      at(t0 + 2760 + 636 + 700, north(0.6)),
      at(t0 + 2760 + 636 + 1080, HOME), // back home
      at(t0 + 2760 + 636 + 1080 + 3600, HOME),
    ];
    const { stops, trips } = segmentLocations(points);
    expect(stops).toHaveLength(3);
    const turn = stops[1]!;
    expect(turn.arriveTst).toBe(t0 + 2760);
    expect(turn.leaveTst).toBe(t0 + 2760 + 636);
    // Anchored on the real far-end fix, not the midpoint between the two fixes.
    expect(turn.lat).toBeCloseTo(north(7.0).lat, 5);
    expect(trips).toHaveLength(2);
    expect(trips[0]!.endTst).toBe(turn.arriveTst);
    expect(trips[1]!.startTst).toBeGreaterThanOrEqual(turn.leaveTst);
    for (const t of trips) {
      for (const s of stops) {
        expect(t.endTst <= s.arriveTst || t.startTst >= s.leaveTst).toBe(true);
      }
    }
  });

  it("marks a 15-minute mid-trip errand stop", () => {
    const t0 = 1_798_320_000;
    const points: RecorderLocation[] = [
      at(t0, HOME),
      at(t0 + 1800, HOME),
      at(t0 + 2100, north(1.5)),
      at(t0 + 2400, north(3.0)), // arrives at errand
      at(t0 + 2400 + 16 * 60, north(3.1, 0.1)), // 16 min later, ~150 m away
      at(t0 + 2400 + 16 * 60 + 300, north(4.5)),
      at(t0 + 2400 + 16 * 60 + 600, north(6.0)), // destination
      at(t0 + 2400 + 16 * 60 + 600 + 3600, north(6.0)),
    ];
    const { stops, trips } = segmentLocations(points);
    expect(stops).toHaveLength(3);
    expect(stops[1]!.arriveTst).toBe(t0 + 2400);
    expect(stops[1]!.leaveTst).toBe(t0 + 2400 + 16 * 60);
    expect(trips).toHaveLength(2);
  });

  it("does not turn a 5-minute traffic-light pause into a stop", () => {
    const t0 = 1_798_340_000;
    const points: RecorderLocation[] = [
      at(t0, HOME),
      at(t0 + 1800, HOME),
      at(t0 + 2100, north(2.0)),
      at(t0 + 2400, north(4.0)), // paused at a light
      at(t0 + 2400 + 5 * 60, north(4.05)), // 5 min later, still there
      at(t0 + 2700 + 5 * 60, north(6.0)),
      at(t0 + 3000 + 5 * 60, north(6.0)),
      at(t0 + 3000 + 5 * 60 + 3600, north(6.0)),
    ];
    const { stops, trips } = segmentLocations(points);
    expect(stops).toHaveLength(2);
    expect(trips).toHaveLength(1);
  });

  it("leaves a short out-and-back ride with a ~10-minute pause under 3 km alone", () => {
    const t0 = 1_798_360_000;
    const points: RecorderLocation[] = [
      at(t0, HOME),
      at(t0 + 1800, HOME),
      at(t0 + 2100, north(2.0)),
      at(t0 + 2100 + 645, north(1.85, 0.1)), // 10.8 min later, ~200 m away
      at(t0 + 2100 + 645 + 70, north(1.4)),
      at(t0 + 2100 + 645 + 270, north(0.5)),
      at(t0 + 2100 + 645 + 460, HOME),
      at(t0 + 2100 + 645 + 460 + 1800, HOME),
    ];
    const { stops } = segmentLocations(points);
    expect(stops).toHaveLength(2);
  });
});
