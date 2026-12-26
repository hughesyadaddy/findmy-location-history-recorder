import { describe, expect, it } from "vitest";
import type {
  GapSegment,
  HotspotCluster,
  RecorderLocation,
  StopSegment,
  TrackAnalysis,
  TripSegment,
} from "@/types/contracts";
import {
  buildHotspotsGeoJson,
  buildStopsGeoJson,
  buildGapsGeoJson,
  buildTripsGeoJson,
  computeAnalysisBounds,
  dwellHeatWeightFromSeconds,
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
    expect(short).toBeGreaterThanOrEqual(8);
    expect(long).toBeLessThanOrEqual(11);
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
    expect(s1?.properties?.pillLabel).toBe("Cafe · 1h · Dec 31");
    expect(s1?.properties?.dwellHeat).toBe(dwellHeatWeightFromSeconds(3600));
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
    expect(TRIP_LINE_COLOR).toBe("#38BDF8");
    // Straight segments through the recorded fixes: no interpolated curve.
    expect(fc.features[0]!.geometry.coordinates.length).toBe(locations.length);
    expect(fc.features[0]!.properties?.lineOpacity).toBe(0.95);
  });

  it("fades older trips when many overlap", () => {
    const multi: TripSegment[] = [
      {
        kind: "trip",
        id: "old",
        startTst: 100,
        endTst: 200,
        distanceM: 100,
        pointTsts: [100, 200],
      },
      {
        kind: "trip",
        id: "new",
        startTst: 5000,
        endTst: 5200,
        distanceM: 200,
        pointTsts: [5000, 5200],
      },
    ];
    const locs: RecorderLocation[] = [
      {
        tst: 100,
        lon: -122.33,
        lat: 47.6,
        username: "u",
        device: "d",
        topic: "t",
      },
      {
        tst: 200,
        lon: -122.329,
        lat: 47.601,
        username: "u",
        device: "d",
        topic: "t",
      },
      {
        tst: 5000,
        lon: -122.33,
        lat: 47.61,
        username: "u",
        device: "d",
        topic: "t",
      },
      {
        tst: 5200,
        lon: -122.328,
        lat: 47.612,
        username: "u",
        device: "d",
        topic: "t",
      },
    ];
    const fc = buildTripsGeoJson(multi, locs, null, [], []);
    const old = fc.features.find((f) => f.properties?.id === "old");
    const newest = fc.features.find((f) => f.properties?.id === "new");
    expect(newest?.properties?.lineOpacity).toBe(0.95);
    expect(old?.properties?.lineOpacity).toBeLessThanOrEqual(0.38);
  });

  it("dims unselected trips when a selection is active", () => {
    const multi: TripSegment[] = [
      {
        kind: "trip",
        id: "old",
        startTst: 100,
        endTst: 200,
        distanceM: 100,
        pointTsts: [100, 200],
      },
      {
        kind: "trip",
        id: "new",
        startTst: 5000,
        endTst: 5200,
        distanceM: 200,
        pointTsts: [5000, 5200],
      },
    ];
    const locs: RecorderLocation[] = [
      {
        tst: 100,
        lon: -122.33,
        lat: 47.6,
        username: "u",
        device: "d",
        topic: "t",
      },
      {
        tst: 200,
        lon: -122.329,
        lat: 47.601,
        username: "u",
        device: "d",
        topic: "t",
      },
      {
        tst: 5000,
        lon: -122.33,
        lat: 47.61,
        username: "u",
        device: "d",
        topic: "t",
      },
      {
        tst: 5200,
        lon: -122.328,
        lat: 47.612,
        username: "u",
        device: "d",
        topic: "t",
      },
    ];
    const fc = buildTripsGeoJson(multi, locs, "new", [], []);
    const old = fc.features.find((f) => f.properties?.id === "old");
    const selected = fc.features.find((f) => f.properties?.id === "new");
    expect(old?.properties?.lineOpacity).toBe(0.12);
    expect(old?.properties?.lineWidth).toBe(1.8);
    expect(selected?.properties?.lineWidth).toBe(5);
  });

  it("has no intermediate route marker features", () => {
    const fc = buildTripsGeoJson(trips, locations, null);
    expect(tripGeoJsonHasOnlyLineFeatures(fc)).toBe(true);
    const pointLike = fc.features.filter(
      (f) => (f.geometry as GeoJSON.Geometry).type === "Point",
    );
    expect(pointLike).toHaveLength(0);
  });

  it("anchors polylines to departure and arrival stop centers", () => {
    const anchorStops: StopSegment[] = [
      {
        kind: "stop",
        id: "home",
        arriveTst: 100,
        leaveTst: 3700,
        lat: 47.6,
        lon: -122.34,
        placeLabel: "Home",
      },
      {
        kind: "stop",
        id: "office",
        arriveTst: 4000,
        leaveTst: 8000,
        lat: 47.61,
        lon: -122.32,
        placeLabel: "Office",
      },
    ];
    const anchorTrip: TripSegment = {
      kind: "trip",
      id: "commute",
      startTst: 3700,
      endTst: 3990,
      distanceM: 800,
      pointTsts: [3710, 3850, 3990],
    };
    const movingOnly: RecorderLocation[] = [
      {
        tst: 3710,
        lon: -122.335,
        lat: 47.602,
        username: "u",
        device: "d",
        topic: "t",
      },
      {
        tst: 3850,
        lon: -122.328,
        lat: 47.606,
        username: "u",
        device: "d",
        topic: "t",
      },
      {
        tst: 3990,
        lon: -122.323,
        lat: 47.6085,
        username: "u",
        device: "d",
        topic: "t",
      },
    ];
    const fc = buildTripsGeoJson(
      [anchorTrip],
      movingOnly,
      null,
      anchorStops,
      [],
    );
    const coords = fc.features[0]!.geometry.coordinates;
    expect(coords[0]).toEqual([-122.34, 47.6]);
    expect(coords[coords.length - 1]).toEqual([-122.32, 47.61]);
  });

  it("does not bridge a trip to a stop when a gap lies between them", () => {
    const anchorStops: StopSegment[] = [
      {
        kind: "stop",
        id: "home",
        arriveTst: 100,
        leaveTst: 500,
        lat: 47.6,
        lon: -122.34,
      },
    ];
    const gaps: GapSegment[] = [
      {
        kind: "gap",
        id: "g1",
        startTst: 600,
        endTst: 4000,
        durationS: 3400,
        fromLat: 47.6,
        fromLon: -122.34,
        toLat: 47.605,
        toLon: -122.33,
        movedM: 900,
      },
    ];
    const afterGapTrip: TripSegment = {
      kind: "trip",
      id: "t-after-gap",
      startTst: 4100,
      endTst: 4300,
      distanceM: 200,
      pointTsts: [4100, 4300],
    };
    const pings: RecorderLocation[] = [
      {
        tst: 4100,
        lon: -122.329,
        lat: 47.604,
        username: "u",
        device: "d",
        topic: "t",
      },
      {
        tst: 4300,
        lon: -122.328,
        lat: 47.605,
        username: "u",
        device: "d",
        topic: "t",
      },
    ];
    const fc = buildTripsGeoJson(
      [afterGapTrip],
      pings,
      null,
      anchorStops,
      gaps,
    );
    const coords = fc.features[0]!.geometry.coordinates;
    expect(coords[0]).toEqual([-122.329, 47.604]);
    expect(coords[0]).not.toEqual([-122.34, 47.6]);
  });

  it("arcs sparse two-point trips and keeps stop anchors exact", () => {
    const anchorStops: StopSegment[] = [
      {
        kind: "stop",
        id: "a",
        arriveTst: 100,
        leaveTst: 500,
        lat: 47.6,
        lon: -122.34,
      },
      {
        kind: "stop",
        id: "b",
        arriveTst: 900,
        leaveTst: 5000,
        lat: 47.605,
        lon: -122.33,
      },
    ];
    const sparseTrip: TripSegment = {
      kind: "trip",
      id: "sparse",
      startTst: 500,
      endTst: 900,
      distanceM: 300,
      pointTsts: [510, 880],
    };
    const pings: RecorderLocation[] = [
      {
        tst: 510,
        lon: -122.3375,
        lat: 47.60125,
        username: "u",
        device: "d",
        topic: "t",
      },
      {
        tst: 880,
        lon: -122.3325,
        lat: 47.60375,
        username: "u",
        device: "d",
        topic: "t",
      },
    ];
    const fc = buildTripsGeoJson(
      [sparseTrip],
      pings,
      null,
      anchorStops,
      [],
    );
    const coords = fc.features[0]!.geometry.coordinates;
    expect(coords.length).toBeGreaterThan(2);
    expect(coords[0]).toEqual([-122.34, 47.6]);
    expect(coords[coords.length - 1]).toEqual([-122.33, 47.605]);
    const mid = coords[Math.floor(coords.length / 2)]!;
    const chordMid = [-122.335, (47.6 + 47.605) / 2] as const;
    const lateral = Math.hypot(mid[0] - chordMid[0], mid[1] - chordMid[1]);
    expect(lateral).toBeGreaterThan(0.0005);
  });
});

describe("buildGapsGeoJson", () => {
  it("includes Find My off pill label on gap lines", () => {
    const gaps: GapSegment[] = [
      {
        kind: "gap",
        id: "g1",
        startTst: 1,
        endTst: 2520,
        durationS: 2520,
        fromLat: 47.6,
        fromLon: -122.34,
        toLat: 47.605,
        toLon: -122.33,
        movedM: 1200,
      },
    ];
    const fc = buildGapsGeoJson(gaps, null, "#64748B");
    expect(fc.features[0]?.properties?.gapLabel).toBe("Find My off · 42m");
    expect(fc.features[0]!.geometry.coordinates).toEqual([
      [-122.34, 47.6],
      [-122.33, 47.605],
    ]);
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
      gaps: [],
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