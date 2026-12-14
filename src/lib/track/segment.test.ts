import { describe, expect, it } from "vitest";
import {
  filterByAccuracy,
  MAX_ACCURACY_M,
  MAX_GAP_SECONDS,
  splitByTimeGaps,
  type TrackPoint,
} from "@/lib/track/filter";
import {
  buildTimelineForSegment,
  detectStopsInSegment,
  STOP_MIN_DURATION_S,
} from "@/lib/track/segment";

function pt(
  tst: number,
  lat: number,
  lon: number,
  acc?: number,
): TrackPoint {
  return { tst, lat, lon, acc };
}

describe("filterByAccuracy", () => {
  it("removes points with accuracy worse than 100m", () => {
    const points = [
      pt(1, 0, 0, 10),
      pt(2, 0, 0, 150),
      pt(3, 0, 0, 100),
      pt(4, 0, 0, undefined),
    ];
    expect(filterByAccuracy(points, MAX_ACCURACY_M)).toEqual([
      pt(1, 0, 0, 10),
      pt(3, 0, 0, 100),
      pt(4, 0, 0, undefined),
    ]);
  });
});

describe("splitByTimeGaps", () => {
  it("splits when gap exceeds 30 minutes", () => {
    const base = 1_700_000_000;
    const points = [
      pt(base, 1, 1),
      pt(base + 60, 1, 1),
      pt(base + 60 + MAX_GAP_SECONDS + 1, 2, 2),
      pt(base + 60 + MAX_GAP_SECONDS + 120, 2, 2),
    ];
    const segs = splitByTimeGaps(points);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toHaveLength(2);
    expect(segs[1]).toHaveLength(2);
  });
});

describe("stop/trip segmentation", () => {
  it("detects a dwell stop and trip between stops", () => {
    const base = 1_700_000_000;
    const homeLat = 47.6;
    const homeLon = -122.3;
    const points: TrackPoint[] = [];

    for (let i = 0; i < 8; i++) {
      points.push(
        pt(base + i * 120, homeLat + i * 0.00001, homeLon, 15),
      );
    }
    const tripStart = base + STOP_MIN_DURATION_S + 60;
    for (let i = 0; i < 5; i++) {
      points.push(
        pt(
          tripStart + i * 180,
          homeLat + 0.01 * i,
          homeLon + 0.01 * i,
          20,
        ),
      );
    }

    const stops = detectStopsInSegment(points, 0);
    expect(stops.length).toBeGreaterThanOrEqual(1);
    expect(stops[0].placeLabel).toBeTruthy();

    const timeline = buildTimelineForSegment(points, 0);
    expect(timeline.items.some((i) => i.kind === "stop")).toBe(true);
    const trip = timeline.items.find((i) => i.kind === "trip");
    expect(trip && trip.kind === "trip" && trip.distanceM).toBeGreaterThan(500);
  });
});