import { describe, expect, it } from "vitest";
import type {
  HotspotCluster,
  RecorderLocation,
  StopSegment,
  TrackAnalysis,
  TripSegment,
} from "@/types/contracts";
import {
  buildHotspotsGeoJson,
  buildStopsGeoJson,
  buildTripsGeoJson,
  computeAnalysisBounds,
  heatIntensityFromVisits,
  stopBubbleRadiusFromDwell,
  tripGeoJsonHasOnlyLineFeatures,
  TRIP_LINE_COLOR,
} from "@/lib/map/geojson";
import { C2_SKY } from "@/lib/map/constants";

const hotspots: HotspotCluster[] = [
  {
    id: "h1",
    lat: 47.61,
    lon: -122.33,
    visitCount: 12,
    totalDwellS: 3600,
    lastVisitTst: 1_700_000_000,
    label: "Home",
  },
  {
    id: "h2",
    lat: 47.62,
    lon: -122.34,
    visitCount: 3,
    totalDwellS: 900,
    lastVisitTst: 1_700_100_000,
  },
];

const stops: StopSegment[] = [
  {
    kind: "stop",
    id: "s1",
    arriveTst: 100,
    leaveTst: 3700,
    lat: 47.605,
    lon: -122.331,
    placeLabel: "Cafe",
  },
  {
    kind: "stop",
    id: "s2",
    arriveTst: 4000,
    leaveTst: 5000,
    lat: 47.608,
    lon: -122.328,
  },
];

const trips: TripSegment[] = [
  {
    kind: "trip",
    id: "t1",
    startTst: 3700,
    endTst: 3990,
    distanceM: 420,
    pointTsts: [3700, 3800, 3900, 3990],
  },
];

const locations: RecorderLocation[] = [
  {
    tst: 3700,
    lon: -122.331,
    lat: 47.605,
    username: "u",
    device: "d",
    topic: "t",
  },
  {
    tst: 3850,
    lon: -122.3295,
    lat: 47.6065,
    username: "u",
    device: "d",
    topic: "t",
  },
  {
    tst: 3990,
    lon: -122.328,
    lat: 47.608,
    username: "u",
    device: "d",
    topic: "t",
  },
];

describe("heatIntensityFromVisits", () => {
  it("clamps between 0.15 and 1.0", () => {
    expect(heatIntensityFromVisits(0, 10)).toBe(0.15);
    expect(heatIntensityFromVisits(10, 10)).toBe(1);
    expect(heatIntensityFromVisits(5, 10)).toBeCloseTo(0.575);
  });
});

describe("stopBubbleRadiusFromDwell", () => {
  it("grows with dwell time", () => {
    const short = stopBubbleRadiusFromDwell(300);
    const long = stopBubbleRadiusFromDwell(8 * 3600);
    expect(long).toBeGreaterThan(short);
    expect(short).toBeGreaterThanOrEqual(10);
    expect(long).toBeLessThanOrEqual(34);
  });
});

describe("buildHotspotsGeoJson", () => {
  it("includes heatIntensity and visitDays on points", () => {
    const fc = buildHotspotsGeoJson(hotspots);
    expect(fc.features).toHaveLength(2);
    const top = fc.features.find((f) => f.properties?.id === "h1");
    expect(top?.properties?.heatIntensity).toBe(1);
    expect(top?.properties?.visitDays).toBe(12);
    expect(top?.geometry.type).toBe("Point");
  });
});

describe("buildStopsGeoJson", () => {
  it("encodes dwell, radius, and selection", () => {
    const fc = buildStopsGeoJson(stops, {
      selectedId: "s1",
      placeNames: { s2: "Office" },
    });
    const s1 = fc.features.find((f) => f.properties?.id === "s1");
    const s2 = fc.features.find((f) => f.properties?.id === "s2");
    expect(s1?.properties?.selected).toBe(true);
    expect(s1?.properties?.placeName).toBe("Cafe");
    expect(s2?.properties?.placeName).toBe("Office");
    expect(s1?.properties?.bubbleRadius).toBeGreaterThan(0);
    expect(s1?.properties?.dwellS).toBe(3600);
  });
});

describe("buildTripsGeoJson", () => {
  it("emits sky-blue LineStrings with trip metadata", () => {
    const fc = buildTripsGeoJson(trips, locations, "t1");
    expect(fc.features).toHaveLength(1);
    const line = fc.features[0]!;
    expect(line.geometry.type).toBe("LineString");
    expect(line.geometry.coordinates.length).toBeGreaterThanOrEqual(2);
    expect(line.properties?.lineColor).toBe(C2_SKY);
    expect(line.properties?.selected).toBe(true);
    expect(TRIP_LINE_COLOR).toBe("#5B9BFF");
  });

  it("has no intermediate route marker features", () => {
    const fc = buildTripsGeoJson(trips, locations, null);
    expect(tripGeoJsonHasOnlyLineFeatures(fc)).toBe(true);
    const pointLike = fc.features.filter(
      (f) => (f.geometry as GeoJSON.Geometry).type === "Point",
    );
    expect(pointLike).toHaveLength(0);
  });
});

describe("computeAnalysisBounds", () => {
  it("wraps stops, hotspots, and live locations", () => {
    const analysis: TrackAnalysis = {
      deviceKey: "u/d",
      fromTst: 0,
      toTst: 9000,
      stops,
      trips,
      hotspots,
      signalGapIds: [],
    };
    const bounds = computeAnalysisBounds(analysis, locations);
    expect(bounds).not.toBeNull();
    const [[west, south], [east, north]] = bounds!;
    expect(west).toBeLessThan(east);
    expect(south).toBeLessThan(north);
    expect(west).toBeLessThanOrEqual(-122.331);
    expect(north).toBeGreaterThanOrEqual(47.608);
  });
});