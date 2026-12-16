import { describe, expect, it } from "vitest";
import {
  MINIMIZED_CHROME_PX,
  nearestSnap,
  snapToHeightPx,
  toggleHandleTap,
} from "@/lib/layout/bottomSheetSnap";

const VH = 800;
const SAFE = 20;

describe("bottomSheetSnap", () => {
  it("minimized height is slim chrome plus safe area", () => {
    expect(snapToHeightPx("minimized", VH, SAFE)).toBe(
      MINIMIZED_CHROME_PX + SAFE,
    );
  });

  it("snaps to nearest of minimized, half, and full", () => {
    expect(nearestSnap(70, VH, SAFE)).toBe("minimized");
    expect(nearestSnap(360, VH, SAFE)).toBe("half");
    expect(nearestSnap(720, VH, SAFE)).toBe("full");
  });

  it("handle tap toggles minimized and half only", () => {
    expect(toggleHandleTap("minimized")).toBe("half");
    expect(toggleHandleTap("half")).toBe("minimized");
    expect(toggleHandleTap("full")).toBe("minimized");
  });
});