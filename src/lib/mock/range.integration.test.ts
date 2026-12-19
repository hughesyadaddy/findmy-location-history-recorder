import { describe, expect, it } from "vitest";
import { getMockLocationsInRange } from "@/lib/mock/data";
import { resolveDateRange } from "@/lib/time/ranges";
import { analyzeTrack } from "@/lib/track";

describe("mock history window", () => {
  it("today range yields stops for friend01", () => {
    const w = resolveDateRange({ preset: "today" });
    const locs = getMockLocationsInRange(
      "friend01",
      "findmy",
      w.recorder.from,
      w.recorder.to,
    );
    expect(locs.length).toBeGreaterThan(0);
    const analysis = analyzeTrack(locs, locs);
    expect(analysis.stops.length).toBeGreaterThan(0);
  });
});