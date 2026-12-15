import { describe, expect, it } from "vitest";
import { MAX_GAP_SECONDS, type TrackPoint } from "@/lib/track/filter";
import { buildTrackLegs, isMovedSignalGap } from "@/lib/track/gaps";
import {
  buildHistoryTimeline,
  detectStopsInSegment,
  STOP_MIN_DURATION_S,
} from "@/lib/track/segment";
import { prepareTrackPoints } from "@/lib/track/filter";
import type { RecorderLocation } from "@/lib/api/types";

function pt(
  tst: number,
  lat: number,
  lon: number,
  acc = 15,
): TrackPoint {
  return { tst, lat, lon, acc };
}

function loc(
  tst: number,
  lat: number,
  lon: number,
): RecorderLocation {
  return {
    tst,
    lat,
    lon,
    username: "alex",
    device: "findmy",
    topic: "t",
  };
}

/** Sparse Find My overnight: ~35 min between fixes, same bed location. */
function sparseOvernightAtHome(): TrackPoint[] {
  const base = 1_735_296_060; // local morning anchor
  const homeLat = 40.7128;
  const homeLon = -74.006;
  const gap = MAX_GAP_SECONDS + 300;
  const points: TrackPoint[] = [];
  for (let i = 0; i < 7; i++) {
    points.push(
      pt(
        base + i * gap,
        homeLat + i * 0.00002,
        homeLon - i * 0.00001,
        12,
      ),
    );
  }
  expect(points[points.length - 1].tst - points[0].tst).toBeGreaterThan(
    STOP_MIN_DURATION_S,
  );
  return points;
}

describe("sparse overnight Find My history", () => {
  it("merges long gaps into one stop when within stop radius", () => {
    const points = sparseOvernightAtHome();
    const stops = detectStopsInSegment(points, 0);
    expect(stops).toHaveLength(1);
    expect(stops[0].pointCount).toBe(7);
    expect(stops[0].leaveTst - stops[0].arriveTst).toBeGreaterThan(3 * 3600);
  });

  it("timeline is one stop — no duplicate signal-gap rows", () => {
    const points = sparseOvernightAtHome();
    const items = buildHistoryTimeline(points);
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe("stop");
    expect(items.filter((i) => i.kind === "signalGap")).toHaveLength(0);
  });

  it("map legs stay solid across stationary gaps; every point retained", () => {
    const points = sparseOvernightAtHome();
    const legs = buildTrackLegs(points);
    expect(legs.some((l) => l.kind === "dashed")).toBe(false);
    expect(legs.filter((l) => l.kind === "solid")).toHaveLength(1);
    expect(legs[0]?.points).toHaveLength(7);

    const prepared = prepareTrackPoints(points.map((p) => loc(p.tst, p.lat, p.lon)));
    expect(prepared.points).toHaveLength(7);
    expect(prepared.legs.filter((l) => l.kind === "dashed")).toHaveLength(0);
  });

  it("emits one moved signal gap when displacement exceeds radius", () => {
    const base = 1_735_296_060;
    const points = [
      pt(base, 40.71, -74.0, 10),
      pt(base + MAX_GAP_SECONDS + 600, 40.75, -74.1, 10),
      pt(base + MAX_GAP_SECONDS + 900, 40.751, -74.101, 10),
    ];
    expect(isMovedSignalGap(points[0], points[1])).toBe(true);
    expect(isMovedSignalGap(points[1], points[2])).toBe(false);

    const items = buildHistoryTimeline(points);
    const gaps = items.filter((i) => i.kind === "signalGap");
    expect(gaps).toHaveLength(1);
    expect(gaps[0].kind === "signalGap" && gaps[0].distanceM).toBeGreaterThan(
      4000,
    );

    const legs = buildTrackLegs(points);
    expect(legs.filter((l) => l.kind === "dashed")).toHaveLength(1);
    expect(legs.filter((l) => l.kind === "solid")).toHaveLength(1);
  });

  it("prefers recorder addr over coordinates in stop label", () => {
    const points = sparseOvernightAtHome();
    points[2] = {
      ...points[2],
      addr: "123 Main St, Brooklyn",
    };
    const stops = detectStopsInSegment(points, 0);
    expect(stops[0].placeLabel).toBe("123 Main St, Brooklyn");
  });
});