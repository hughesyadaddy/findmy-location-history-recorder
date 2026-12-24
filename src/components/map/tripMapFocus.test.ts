import { describe, expect, it } from "vitest";
import type { RecorderLocation, TripSegment } from "@/types/contracts";
import {
  boundsForTripFocus,
  coordinatesForTripFocus,
  maxZoomForTripDistance,
} from "./tripMapFocus";

const trip: TripSegment = {
  kind: "trip",
  id: "trip-1",
  startTst: 100,
  endTst: 200,
  distanceM: 1200,
  pointTsts: [120, 180],
};

function loc(
  tst: number,
  lon: number,
  lat: number,
): RecorderLocation {
  return {
    username: "u",
    device: "d",
    topic: "owntracks/u/d",
    lat,
    lon,
    tst,
    acc: 10,
    batt: 80,
    name: "User",
  };
}

describe("coordinatesForTripFocus", () => {
  it("uses location breadcrumbs inside the trip window", () => {
    // ~1 minute apart at city speeds (faster jumps are filtered as teleports).
    const locations = [
      loc(50, -122.41, 37.705),
      loc(120, -122.4, 37.71),
      loc(180, -122.39, 37.715),
      loc(250, -122.38, 37.72),
    ];
    const coords = coordinatesForTripFocus(trip, locations, [], []);
    expect(coords).toEqual([
      [-122.4, 37.71],
      [-122.39, 37.715],
    ]);
  });
});

describe("boundsForTripFocus", () => {
  it("returns southwest/northeast bounds for a trip path", () => {
    const locations = [
      loc(120, -122.4, 37.71),
      loc(190, -122.38, 37.72),
    ];
    const bounds = boundsForTripFocus(trip, locations, [], []);
    expect(bounds).toEqual([
      [-122.4, 37.71],
      [-122.38, 37.72],
    ]);
  });

  it("pads a single-point trip", () => {
    const bounds = boundsForTripFocus(
      trip,
      [loc(150, -122.33, 37.77)],
      [],
      [],
    );
    expect(bounds).not.toBeNull();
    const [[west, south], [east, north]] = bounds!;
    expect(east - west).toBeGreaterThan(0);
    expect(north - south).toBeGreaterThan(0);
  });

  it("does not extend bounds beyond the recorded fixes of a two-point trip", () => {
    const locations = [
      loc(120, -122.4, 37.71),
      loc(190, -122.38, 37.71),
    ];
    const bounds = boundsForTripFocus(
      { ...trip, distanceM: 50 },
      locations,
      [],
      [],
    );
    expect(bounds).not.toBeNull();
    const [[west, south], [east, north]] = bounds!;
    expect(west).toBe(-122.4);
    expect(east).toBe(-122.38);
    expect(south).toBe(37.71);
    expect(north).toBe(37.71);
  });
});

describe("maxZoomForTripDistance", () => {
  it("zooms tighter for short walks", () => {
    expect(maxZoomForTripDistance(100)).toBe(16.5);
    expect(maxZoomForTripDistance(800)).toBe(15.5);
    expect(maxZoomForTripDistance(5000)).toBe(14.5);
  });
});