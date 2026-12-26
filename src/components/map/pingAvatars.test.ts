import { describe, expect, it } from "vitest";
import type { RecorderLocation, TripSegment } from "@/types/contracts";
import { selectBreadcrumbPoints, selectPingAvatarPoints } from "./pingAvatars";

const pt = (tst: number, lat: number, lon: number): RecorderLocation => ({
  tst,
  lat,
  lon,
  username: "u",
  device: "d",
  topic: "t",
  acc: 10,
});

describe("ping markers and raw dots only while a trip is selected", () => {
  const trip: TripSegment = {
    kind: "trip",
    id: "t1",
    startTst: 200,
    endTst: 500,
    distanceM: 1200,
    pointTsts: [200, 350, 500],
  };
  const other: TripSegment = { ...trip, id: "t2", startTst: 600, endTst: 900 };
  const locs = [
    pt(100, 40.74, -73.92),
    pt(200, 40.741, -73.92),
    pt(350, 40.745, -73.92),
    pt(500, 40.75, -73.92),
    pt(700, 40.76, -73.92),
    pt(800, 40.765, -73.92),
  ];

  it("shows no ping face markers when no trip is selected", () => {
    expect(selectPingAvatarPoints(locs, null)).toEqual([]);
  });

  it("shows only the selected trip's recorded pings", () => {
    expect(selectPingAvatarPoints(locs, trip).map((p) => p.tst)).toEqual([200, 350, 500]);
    expect(selectPingAvatarPoints(locs, other).map((p) => p.tst)).toEqual([700, 800]);
  });

  it("shows no raw dot breadcrumbs when no trip is selected", () => {
    expect(selectBreadcrumbPoints(locs, null)).toEqual([]);
  });

  it("shows only the selected trip's raw dots", () => {
    expect(selectBreadcrumbPoints(locs, trip).map((p) => p.tst)).toEqual([200, 350, 500]);
  });
});
