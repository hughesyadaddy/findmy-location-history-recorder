import { describe, expect, it } from "vitest";
import {
  barHeightPx,
  nearestSnap,
  snapToHeightPx,
  toggleHandleTap,
} from "./sheetSnap";

const VH = 844;
const SAFE = 34;

describe("sheetSnap", () => {
  it("maps bar/half/full to expected heights", () => {
    expect(snapToHeightPx("bar", VH, SAFE)).toBe(barHeightPx(SAFE));
    expect(snapToHeightPx("half", VH, SAFE)).toBeCloseTo(VH * 0.46, 4);
    expect(snapToHeightPx("full", VH, SAFE)).toBeCloseTo(VH * 0.9, 4);
  });

  it("snaps dragged heights to nearest of bar, half, full", () => {
    const barH = snapToHeightPx("bar", VH, SAFE);
    const halfH = snapToHeightPx("half", VH, SAFE);
    const fullH = snapToHeightPx("full", VH, SAFE);

    expect(nearestSnap(barH + 5, VH, SAFE)).toBe("bar");
    expect(nearestSnap(halfH - 20, VH, SAFE)).toBe("half");
    expect(nearestSnap(halfH, VH, SAFE)).toBe("half");
    expect(nearestSnap(halfH + 30, VH, SAFE)).toBe("half");
    expect(nearestSnap(fullH - 10, VH, SAFE)).toBe("full");
    expect(nearestSnap(fullH + 100, VH, SAFE)).toBe("full");
  });

  it("toggleHandleTap only alternates bar and half", () => {
    expect(toggleHandleTap("bar")).toBe("half");
    expect(toggleHandleTap("half")).toBe("bar");
    expect(toggleHandleTap("full")).toBe("bar");
  });
});