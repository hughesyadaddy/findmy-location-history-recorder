import { describe, expect, it } from "vitest";
import { clampMapFitPadding, mapFitPadding } from "@/lib/map/fitPadding";

describe("mapFitPadding", () => {
  it("adds breathe and header clearance to HUD insets", () => {
    expect(mapFitPadding({ top: 10, bottom: 20, left: 30 })).toEqual({
      top: 10 + 24 + 28,
      bottom: 20 + 24 + 34,
      left: 30 + 24 + 24,
      right: 24 + 24,
    });
  });

  it("clamps padding when canvas size is provided", () => {
    const pad = mapFitPadding(
      { top: 200, bottom: 200, left: 120, right: 120 },
      { width: 320, height: 480 },
    );
    expect((pad.top ?? 0) + (pad.bottom ?? 0)).toBeLessThanOrEqual(
      480 * 0.65 + 0.01,
    );
    expect((pad.left ?? 0) + (pad.right ?? 0)).toBeLessThanOrEqual(
      320 * 0.65 + 0.01,
    );
  });
});

describe("clampMapFitPadding", () => {
  it("scales vertical and horizontal sums proportionally", () => {
    const out = clampMapFitPadding(
      { top: 100, bottom: 100, left: 90, right: 90 },
      200,
      200,
    );
    expect(out.top! + out.bottom!).toBeCloseTo(200 * 0.65, 5);
    expect(out.left! + out.right!).toBeCloseTo(200 * 0.65, 5);
  });
});