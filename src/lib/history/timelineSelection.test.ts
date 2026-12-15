import { describe, expect, it } from "vitest";
import { MAX_GAP_SECONDS, type TrackPoint } from "@/lib/track/filter";
import { buildTrackLegs, type TrackLeg } from "@/lib/track/gaps";
import { buildHistoryTimeline } from "@/lib/track/segment";
import {
  selectionForPointTst,
  selectionKey,
  selectionMetaForLeg,
  toggleSelection,
} from "@/lib/history/timelineSelection";

function pt(tst: number, lat: number, lon: number): TrackPoint {
  return { tst, lat, lon, acc: 10 };
}

describe("timelineSelection", () => {
  it("toggle clears when selecting the same row again", () => {
    const sel = { kind: "stop" as const, id: "s-0-0" };
    expect(toggleSelection(sel, sel)).toBeNull();
    expect(toggleSelection(null, sel)).toEqual(sel);
  });

  it("maps sparse overnight points to one stop id", () => {
    const base = 1_735_296_060;
    const homeLat = 40.7128;
    const homeLon = -74.006;
    const gap = MAX_GAP_SECONDS + 300;
    const points: TrackPoint[] = [];
    for (let i = 0; i < 5; i++) {
      points.push(pt(base + i * gap, homeLat, homeLon));
    }
    const timeline = buildHistoryTimeline(points);
    const stop = timeline.find((i) => i.kind === "stop");
    expect(stop).toBeDefined();
    const rowId = { kind: "stop" as const, id: stop!.id };
    expect(selectionKey(rowId)).toBe(`stop:${stop!.id}`);
    expect(selectionForPointTst(points[2].tst, timeline)).toEqual(rowId);
    expect(selectionForPointTst(points[0].tst, timeline)).toEqual(rowId);
  });

  it("maps long stationary solid leg to stop", () => {
    const base = 1_735_296_060;
    const gap = MAX_GAP_SECONDS + 300;
    const points = [
      pt(base, 40.7128, -74.006),
      pt(base + gap, 40.7128, -74.006),
      pt(base + gap * 2, 40.7128, -74.006),
    ];
    const timeline = buildHistoryTimeline(points);
    const solid: TrackLeg = { kind: "solid", points };
    expect(selectionMetaForLeg(solid, timeline)?.kind).toBe("stop");
  });

  it("maps moved dashed leg to signal gap row", () => {
    const base = 1_735_296_060;
    const points = [
      pt(base, 40.71, -74.0),
      pt(base + MAX_GAP_SECONDS + 600, 40.75, -74.1),
      pt(base + MAX_GAP_SECONDS + 900, 40.751, -74.101),
    ];
    const timeline = buildHistoryTimeline(points);
    const dashed = buildTrackLegs(points).find((l) => l.kind === "dashed");
    expect(dashed).toBeDefined();
    const gap = timeline.find((i) => i.kind === "signalGap");
    expect(gap?.kind).toBe("signalGap");
    expect(selectionMetaForLeg(dashed!, timeline)).toEqual(
      gap ? { kind: "signalGap", id: gap.id } : null,
    );
  });
});