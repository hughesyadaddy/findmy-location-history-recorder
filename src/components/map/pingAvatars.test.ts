import { describe, expect, it } from "vitest";
import type { RecorderLocation, StopSegment, TripSegment } from "@/types/contracts";
import { selectPingAvatarPoints } from "./pingAvatars";

const pt = (tst: number, lat: number, lon: number): RecorderLocation => ({
  tst,
  lat,
  lon,
  username: "u",
  device: "d",
  topic: "t",
  acc: 10,
});

describe("selectPingAvatarPoints", () => {
  const stops: StopSegment[] = [
    { kind: "stop", id: "s1", arriveTst: 100, leaveTst: 200, lat: 40.74, lon: -73.92, pointCount: 2 },
  ];
  const trip: TripSegment = {
    kind: "trip",
    id: "t1",
    startTst: 200,
    endTst: 500,
    distanceM: 1200,
    pointTsts: [200, 350, 500],
  };

  it("returns every recorded ping inside a selected trip", () => {
    const locs = [
      pt(100, 40.74, -73.92),
      pt(200, 40.741, -73.92),
      pt(350, 40.745, -73.92),
      pt(500, 40.750, -73.92),
      pt(700, 40.760, -73.92),
    ];
    const picked = selectPingAvatarPoints(locs, stops, trip);
    expect(picked.map((p) => p.tst)).toEqual([200, 350, 500]);
  });

  it("skips pings sitting directly on stop centroids in full-track view", () => {
    const locs = [
      pt(100, 40.74, -73.92), // on stop s1
      pt(350, 40.745, -73.92), // moving ping
      pt(500, 40.750, -73.92), // moving ping
    ];
    const picked = selectPingAvatarPoints(locs, stops, null);
    expect(picked.map((p) => p.tst)).toEqual([350, 500]);
  });
});
