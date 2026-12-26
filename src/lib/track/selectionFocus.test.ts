import { describe, expect, it } from "vitest";
import type { GapSegment, StopSegment, TripSegment } from "@/types/contracts";
import {
  incomingTripForStop,
  outgoingTripForStop,
  selectionFocus,
} from "./selectionFocus";

const stop = (id: string, arriveTst: number, leaveTst: number, lat = 40.7, lon = -73.95): StopSegment => ({
  kind: "stop",
  id,
  arriveTst,
  leaveTst,
  lat,
  lon,
});
const trip = (
  id: string,
  startTst: number,
  endTst: number,
  originStopId?: string,
  destStopId?: string,
): TripSegment => ({
  kind: "trip",
  id,
  startTst,
  endTst,
  distanceM: 3000,
  pointTsts: [startTst, endTst],
  ...(originStopId ? { originStopId } : {}),
  ...(destStopId ? { destStopId } : {}),
});

// Home -> Crown Heights turnaround (brief) -> Home, with the return leg's first
// moving fix ~10 min after the stop ended and no originStopId link.
const home1 = stop("home1", 0, 1000, 40.72, -73.95);
const crown = stop("crown", 1900, 2500, 40.67, -73.94);
const home2 = stop("home2", 3500, 9000, 40.72, -73.95);
const out = trip("out", 1060, 1900, "home1", "crown");
const back = trip("back", 3100, 3420, undefined, "home2");
const analysis = { stops: [home1, crown, home2], trips: [out, back], gaps: [] as GapSegment[] };

describe("selectionFocus", () => {
  it("finds the incoming and outgoing trips of a turnaround stop", () => {
    expect(incomingTripForStop(crown, analysis.trips, analysis.stops)?.id).toBe("out");
    expect(outgoingTripForStop(crown, analysis.trips, analysis.stops)?.id).toBe("back");
  });

  it("selecting a stop focuses both adjacent legs and their far-end stops", () => {
    const f = selectionFocus(analysis, "crown")!;
    expect(f.kind).toBe("stop");
    expect([...f.tripIds].sort()).toEqual(["back", "out"]);
    expect([...f.stopIds].sort()).toEqual(["crown", "home1", "home2"]);
    expect(f.incomingTrip?.id).toBe("out");
    expect(f.outgoingTrip?.id).toBe("back");
  });

  it("selecting a trip focuses its departure and arrival stops", () => {
    const f = selectionFocus(analysis, "back")!;
    expect(f.kind).toBe("trip");
    expect([...f.tripIds]).toEqual(["back"]);
    expect([...f.stopIds].sort()).toEqual(["crown", "home2"]);
    expect(f.departureStop?.id).toBe("crown");
    expect(f.arrivalStop?.id).toBe("home2");
  });

  it("handles first/last stops with only one adjacent leg", () => {
    const first = selectionFocus(analysis, "home1")!;
    expect(first.incomingTrip).toBeNull();
    expect(first.outgoingTrip?.id).toBe("out");
    const last = selectionFocus(analysis, "home2")!;
    expect(last.incomingTrip?.id).toBe("back");
    expect(last.outgoingTrip).toBeNull();
  });

  it("does not link legs across a Find My gap", () => {
    const gap: GapSegment = {
      kind: "gap",
      id: "g",
      startTst: 2600,
      endTst: 3000,
      durationS: 400,
      fromLat: 40.67,
      fromLon: -73.94,
      toLat: 40.7,
      toLon: -73.95,
      movedM: 3000,
    };
    const f = selectionFocus({ ...analysis, gaps: [gap] }, "crown")!;
    expect(f.outgoingTrip).toBeNull();
    expect([...f.tripIds]).toEqual(["out"]);
  });

  it("returns null with no selection or for a gap selection", () => {
    expect(selectionFocus(analysis, null)).toBeNull();
    expect(selectionFocus(analysis, "gap-1")).toBeNull();
  });
});
