import { describe, expect, it } from "vitest";
import { timelineItemPeekTitle } from "@/lib/history/timelinePeek";
import type { TimelineItem } from "@/lib/track/segment";

describe("timelineItemPeekTitle", () => {
  it("summarizes stop and trip rows", () => {
    const stop: TimelineItem = {
      kind: "stop",
      id: "s-1",
      arriveTst: 1_700_000_000,
      leaveTst: 1_700_000_600,
      placeLabel: "Home",
      lat: 47.6,
      lon: -122.3,
      pointCount: 3,
    };
    expect(timelineItemPeekTitle(stop)).toContain("Stop");
    expect(timelineItemPeekTitle(stop)).toContain("Home");

    expect(
      timelineItemPeekTitle(stop, {
        name: "Equinox SoHo",
        category: "gym",
        categoryLabel: "Gym",
        address: "69 Mercer St",
        nearby: [],
        source: "google",
        confidence: "high",
      }),
    ).toContain("Equinox SoHo · Gym");

    const trip: TimelineItem = {
      kind: "trip",
      id: "t-1",
      startTst: 1,
      endTst: 601,
      distanceM: 1200,
      points: [],
    };
    expect(timelineItemPeekTitle(trip)).toMatch(/^Trip/);
  });
});