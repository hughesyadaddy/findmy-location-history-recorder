import { format } from "date-fns";
import { describe, expect, it } from "vitest";
import { DEVICE_NAME } from "@/lib/config";
import { getMockLocations, resetMockStore } from "@/lib/mock/store";
import { prepareTrackPoints } from "@/lib/track/filter";

describe("mock store locations", () => {
  it("returns history points for today", () => {
    resetMockStore();
    const day = format(new Date(), "yyyy-MM-dd");
    const pts = getMockLocations("friend01", DEVICE_NAME, day, day);
    expect(pts.length).toBeGreaterThan(3);
    const { segments, filteredCount } = prepareTrackPoints(pts);
    expect(filteredCount).toBeLessThan(pts.length);
    expect(segments.flat().length).toBeGreaterThan(3);
  });
});