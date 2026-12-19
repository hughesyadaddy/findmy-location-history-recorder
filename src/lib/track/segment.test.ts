import { describe, expect, it } from "vitest";
import type { RecorderLocation } from "@/types/contracts";
import { STOP_MIN_DURATION_S } from "./constants";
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
  it("ends travel before a long offline gap", () => {
    const t0 = 1_700_000_000;
    const points: RecorderLocation[] = [
      loc(t0, 30, -97),
      loc(t0 + STOP_MIN_DURATION_S, 30, -97),
      loc(t0 + STOP_MIN_DURATION_S + 400, 30.01, -97),
      loc(t0 + STOP_MIN_DURATION_S + 5000, 30.5, -97),
    ];
    const { signalGapIds, trips } = segmentLocations(points);
    expect(signalGapIds.length).toBeGreaterThanOrEqual(1);
    for (const trip of trips) {
      const span = trip.endTst - trip.startTst;
      expect(span).toBeLessThan(4000);
    }
  });
});