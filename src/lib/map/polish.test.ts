import { describe, expect, it } from "vitest";
import {
  buildLegPillsGeoJson,
  buildStopsGeoJson,
  buildTripsGeoJson,
} from "@/lib/map/geojson";
import { segmentFilteredPoints } from "@/lib/track/segment";
import type { RecorderLocation, StopSegment, TripSegment } from "@/types/contracts";

const base = { username: "hernan", device: "findmy", topic: "owntracks/hernan/findmy" };

describe("FMT-63 map & accuracy polish", () => {
  it("includes sparse departure-leg distance from the previous stop in trip.distanceM", () => {
    const pts: RecorderLocation[] = [
      // Stop A at Brooklyn Av/Bergen St (~10m)
      { ...base, lat: 40.6759, lon: -73.9443, tst: 1000 },
      { ...base, lat: 40.6759, lon: -73.9443, tst: 1450 },
      { ...base, lat: 40.6759, lon: -73.9443, tst: 1900 },
      // Sparse moving ping 3 miles north, then arrival at Home
      { ...base, lat: 40.719, lon: -73.936, tst: 2200 },
      { ...base, lat: 40.7387, lon: -73.9281, tst: 2600 },
      { ...base, lat: 40.7387, lon: -73.9281, tst: 3400 },
    ];
    const seg = segmentFilteredPoints(pts);
    expect(seg.stops.length).toBe(2);
    expect(seg.trips.length).toBe(1);
    // Straight-line distance is ~7.1 km (~4.4 mi); must NOT be just the last ~2.3 km leg.
    expect(seg.trips[0]!.distanceM).toBeGreaterThan(6000);
    expect(seg.trips[0]!.originStopId).toBe(seg.stops[0]!.id);
    expect(seg.trips[0]!.destStopId).toBe(seg.stops[1]!.id);
  });

  it("differentiates incoming and outgoing trip colors, legRoles, and floating pills", () => {
    const homeA: StopSegment = {
      kind: "stop", id: "stop-home-1", lat: 40.7387, lon: -73.9281,
      arriveTst: 0, leaveTst: 1000, pointCount: 3,
    };
    const dest: StopSegment = {
      kind: "stop", id: "stop-dest", lat: 40.6759, lon: -73.9443,
      arriveTst: 2000, leaveTst: 2600, pointCount: 2,
    };
    const homeB: StopSegment = {
      kind: "stop", id: "stop-home-2", lat: 40.7387, lon: -73.9281,
      arriveTst: 3600, leaveTst: 7200, pointCount: 5,
    };
    const other: StopSegment = {
      kind: "stop", id: "stop-other", lat: 40.718, lon: -73.96,
      arriveTst: 8000, leaveTst: 9000, pointCount: 2,
    };
    const inTrip: TripSegment = {
      kind: "trip", id: "trip-in", startTst: 1100, endTst: 2000,
      distanceM: 7500, pointTsts: [1100, 2000],
      transport: { mode: "car", label: "Driving", confidence: "high", avgSpeedKmh: 30, maxSpeedKmh: 45, reason: "Road" },
    };
    const outTrip: TripSegment = {
      kind: "trip", id: "trip-out", startTst: 2900, endTst: 3600,
      distanceM: 7400, pointTsts: [2900, 3600],
      transport: { mode: "car", label: "Driving", confidence: "high", avgSpeedKmh: 30, maxSpeedKmh: 45, reason: "Road" },
    };
    const locs: RecorderLocation[] = [
      { ...base, lat: 40.7387, lon: -73.9281, tst: 1000 },
      { ...base, lat: 40.71, lon: -73.935, tst: 1100 },
      { ...base, lat: 40.6759, lon: -73.9443, tst: 2000 },
      { ...base, lat: 40.6759, lon: -73.9443, tst: 2600 },
      { ...base, lat: 40.71, lon: -73.935, tst: 2900 },
      { ...base, lat: 40.7387, lon: -73.9281, tst: 3600 },
    ];

    const tripsGeo = buildTripsGeoJson(
      [inTrip, outTrip],
      locs,
      dest.id,
      [homeA, dest, homeB, other],
      [],
      null,
      new Set([inTrip.id, outTrip.id]),
      { incomingTripId: inTrip.id, outgoingTripId: outTrip.id, theme: "dark" },
    );
    const inFeat = tripsGeo.features.find((f) => f.properties?.id === "trip-in");
    const outFeat = tripsGeo.features.find((f) => f.properties?.id === "trip-out");
    expect(inFeat?.properties?.legRole).toBe("incoming");
    expect(outFeat?.properties?.legRole).toBe("outgoing");
    expect(inFeat?.properties?.lineColor).not.toBe(outFeat?.properties?.lineColor);

    const pills = buildLegPillsGeoJson(
      [inTrip, outTrip],
      locs,
      [homeA, dest, homeB, other],
      [],
      null,
      { selectedStop: dest, incomingTrip: inTrip, outgoingTrip: outTrip },
    );
    // No big floating IN/OUT pills on the map — sidebar tiles act as the legend.
    expect(pills.features.length).toBe(0);
    expect(inFeat?.properties?.lineOpacity).toBeCloseTo(0.45, 2);
    expect(outFeat?.properties?.lineOpacity).toBeCloseTo(0.45, 2);

    // Stops: dimmed unrelated stop label is hidden; duplicate Home return label is deduped
    const stopsGeo = buildStopsGeoJson([homeA, dest, homeB, other], {
      selectedId: dest.id,
      focusStopIds: new Set([homeA.id, dest.id, homeB.id]),
      originStopId: homeA.id,
      destStopId: homeB.id,
      placeNames: {
        "stop-home-1": "Home",
        "stop-dest": "Brooklyn Av/Bergen St",
        "stop-home-2": "Home",
        "stop-other": "Vuori",
      },
    });
    const otherFeat = stopsGeo.features.find((f) => f.properties?.id === "stop-other");
    const homeAFeat = stopsGeo.features.find((f) => f.properties?.id === "stop-home-1");
    const homeBFeat = stopsGeo.features.find((f) => f.properties?.id === "stop-home-2");
    expect(otherFeat?.properties?.pillLabel).toBe("");
    expect(homeAFeat?.properties?.pillLabel).toBe("Home");
    expect(homeBFeat?.properties?.pillLabel).toBe("");
  });
});
