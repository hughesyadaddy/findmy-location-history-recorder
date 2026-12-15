import { describe, expect, it } from "vitest";
import { presetHistoryRange } from "@/components/history/dateRanges";
import { DEVICE_NAME } from "@/lib/config";
import { getMockLocations, resetMockStore } from "@/lib/mock/store";
import { prepareTrackPoints } from "@/lib/track/filter";

describe("mock store locations", () => {
  it("returns history points for today", () => {
    resetMockStore();
    const now = new Date(2026, 11, 15, 14, 0, 0);
    const range = presetHistoryRange("today", undefined, now);
    const pts = getMockLocations(
      "friend01",
      DEVICE_NAME,
      range.apiFrom,
      range.apiTo,
    );
    expect(pts.length).toBeGreaterThan(3);
    const { segments, filteredCount } = prepareTrackPoints(pts);
    expect(filteredCount).toBeLessThan(pts.length);
    expect(segments.flat().length).toBeGreaterThan(3);
  });
});