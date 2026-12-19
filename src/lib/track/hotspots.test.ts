import { describe, expect, it } from "vitest";
import type { RecorderLocation } from "@/types/contracts";
import { HOTSPOT_RADIUS_M, STOP_MIN_DURATION_S } from "./constants";
import {
  analyzeTrack,
  attachHotspotsToStops,
  buildThirtyDayHotspots,
  computeHeatIntensity,
} from "./hotspots";
import { segmentLocations } from "./segment";

function loc(
  tst: number,
  lat: number,
  lon: number,
): RecorderLocation {
  return {
    tst,
    lat,
    lon,
    username: "alice",
    device: "phone",
    topic: "t",
    acc: 15,
  };
}

function stationaryBlock(
  startTst: number,
  lat: number,
  lon: number,
  durationS: number,
): RecorderLocation[] {
  const pts: RecorderLocation[] = [];
  const endTst = startTst + durationS;
  for (let t = startTst; t <= endTst; t += 300) {
    pts.push(loc(t, lat, lon));
  }
  if (pts.at(-1)!.tst < endTst) {
    pts.push(loc(endTst, lat, lon));
  }
  return pts;
}

describe("30-day hotspot clustering", () => {
  it("clusters stops within 60 m and counts distinct local calendar days", () => {
    const day = 86_400;
    const base = 1_700_000_000;
    const lat = 30.0;
    const lon = -97.0;
    const nearLat = lat + 30 / 111_000;
    const locations: RecorderLocation[] = [
      ...stationaryBlock(base, lat, lon, STOP_MIN_DURATION_S),
      ...stationaryBlock(base + day, nearLat, lon, STOP_MIN_DURATION_S),
      ...stationaryBlock(base + 2 * day, lat, lon, STOP_MIN_DURATION_S),
    ];
    const hotspots = buildThirtyDayHotspots(locations);
    expect(hotspots).toHaveLength(1);
    expect(hotspots[0].visitDays).toBe(3);
    expect(hotspots[0].visitCount).toBe(3);
    expect(computeHeatIntensity(3)).toBeGreaterThan(computeHeatIntensity(1));
  });
});

describe("attachHotspotsToStops", () => {
  it("inherits visitDays and heat from 30-day cluster", () => {
    const base = 1_700_000_000;
    const thirty = [
      ...stationaryBlock(base, 30, -97, STOP_MIN_DURATION_S),
      ...stationaryBlock(base + 86_400, 30, -97, STOP_MIN_DURATION_S),
    ];
    const hotspots = buildThirtyDayHotspots(thirty);
    const { stops } = segmentLocations(thirty);
    const enriched = attachHotspotsToStops(stops, hotspots);
    expect(enriched[0].hotspotId).toBeDefined();
    expect(enriched[0].visitDays).toBe(2);
    expect(enriched[0].heatIntensity).toBeGreaterThan(0.14);
    const d =
      Math.abs(enriched[0].lat - hotspots[0].lat) +
      Math.abs(enriched[0].lon - hotspots[0].lon);
    expect(d).toBeLessThan(HOTSPOT_RADIUS_M / 50_000);
  });
});

describe("analyzeTrack", () => {
  it("returns a full TrackAnalysis for active range", () => {
    const base = 1_700_000_000;
    const active = stationaryBlock(base, 30.5, -97.5, STOP_MIN_DURATION_S);
    const analysis = analyzeTrack(active, active);
    expect(analysis.deviceKey).toBe("alice/phone");
    expect(analysis.stops.length).toBeGreaterThanOrEqual(1);
    expect(analysis.hotspots.length).toBeGreaterThanOrEqual(1);
  });
});