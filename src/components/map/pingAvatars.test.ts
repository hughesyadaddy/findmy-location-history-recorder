import { describe, expect, it } from "vitest";
import {
  selectBreadcrumbPoints,
  selectPingAvatarPoints,
} from "@/components/map/pingAvatars";
import type { RecorderLocation, TripSegment } from "@/types/contracts";

const base = { username: "hernan", device: "findmy", topic: "owntracks/hernan/findmy" };
const pts: RecorderLocation[] = [
  { ...base, lat: 40.71, lon: -73.95, tst: 100 },
  { ...base, lat: 40.72, lon: -73.94, tst: 200 },
  { ...base, lat: 40.73, lon: -73.93, tst: 350 },
  { ...base, lat: 40.74, lon: -73.92, tst: 500 },
  { ...base, lat: 40.75, lon: -73.91, tst: 650 },
];

const trip: TripSegment = {
  kind: "trip",
  id: "trip-200",
  startTst: 200,
  endTst: 500,
  distanceM: 3200,
  pointTsts: [200, 350, 500],
};

describe("ping markers and optional raw dots", () => {
  it("never renders giant face avatar bubbles on GPS pings", () => {
    expect(selectPingAvatarPoints(pts, null)).toEqual([]);
    expect(selectPingAvatarPoints(pts, trip)).toEqual([]);
  });

  it("hides raw dot breadcrumbs by default even when a trip is selected", () => {
    expect(selectBreadcrumbPoints(pts, null)).toEqual([]);
    expect(selectBreadcrumbPoints(pts, trip)).toEqual([]);
  });

  it("shows only the selected trip's raw dots when explicitly toggled on", () => {
    expect(selectBreadcrumbPoints(pts, trip, true).map((p) => p.tst)).toEqual([
      200, 350, 500,
    ]);
  });
});
