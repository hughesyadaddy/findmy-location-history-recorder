import { describe, expect, it } from "vitest";
import type { RecorderLocation, TripSegment } from "@/types/contracts";
import {
  boundsForTripFocus,
  coordinatesForTripFocus,
  maxZoomForTripDistance,
  smoothedCoordinatesForTripFocus,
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
    const locations = [
      loc(50, -122.5, 37.7),
      loc(120, -122.4, 37.71),
      loc(180, -122.3, 37.72),
      loc(250, -122.2, 37.73),
    ];
    const coords = coordinatesForTripFocus(trip, locations, [], []);
    expect(coords).toEqual([
      [-122.4, 37.71],
      [-122.3, 37.72],
    ]);
  });
});

describe("boundsForTripFocus", () => {
  it("returns southwest/northeast bounds for a trip path", () => {
    const locations = [
      loc(120, -122.4, 37.71),
      loc(180, -122.2, 37.75),
    ];
    const bounds = boundsForTripFocus(trip, locations, [], []);
    expect(bounds).toEqual([
      [-122.4, 37.71],
      [-122.2, 37.75],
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

  it("includes curved arc latitude in bounds for two-point trips", () => {
    const locations = [
      loc(120, -122.4, 37.71),
      loc(180, -122.2, 37.71),
    ];
    const rawBounds = boundsForTripFocus(
      { ...trip, distanceM: 50 },
      locations,
      [],
      [],
    );
    const chordOnlySouth = 37.71;
    const smoothed = smoothedCoordinatesForTripFocus(
      trip,
      locations,
      [],
      [],
    );
    expect(smoothed.length).toBeGreaterThan(2);
    const maxLat = Math.max(...smoothed.map((c) => c[1]));
    expect(maxLat).not.toBe(chordOnlySouth);
    const [[, south], [, north]] = rawBounds!;
    expect(north).toBeGreaterThan(chordOnlySouth);
    expect(north - south).toBeGreaterThan(0.0005);
  });
});

describe("maxZoomForTripDistance", () => {
  it("zooms tighter for short walks", () => {
    expect(maxZoomForTripDistance(100)).toBe(16.5);
    expect(maxZoomForTripDistance(800)).toBe(15.5);
    expect(maxZoomForTripDistance(5000)).toBe(14.5);
  });
});