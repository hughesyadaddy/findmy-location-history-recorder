import { describe, expect, it } from "vitest";
import {
  dwellHeatWeight,
  formatGapPillLabel,
  formatStopPillLabel,
  stopLabelPriority,
  tripRecencyStyle,
} from "@/lib/map/labels";

describe("stop and gap pill labels", () => {
  it("formats place and dwell on stop pills", () => {
    expect(formatStopPillLabel("Home", 11 * 3600 + 40 * 60)).toBe(
      "Home · 11h 40m",
    );
    expect(formatStopPillLabel("", 45 * 60)).toBe("Stop · 45m");
  });

  it("formats Find My off gap badges", () => {
    expect(formatGapPillLabel(42 * 60)).toBe("Find My off · 42m");
  });
});

describe("tripRecencyStyle", () => {
  it("keeps selected and newest trips bright", () => {
    expect(tripRecencyStyle(2, 5, true).lineOpacity).toBe(0.95);
    expect(tripRecencyStyle(0, 5, false).lineOpacity).toBe(0.95);
  });

  it("fades older trips into 0.22–0.38 band", () => {
    const oldest = tripRecencyStyle(4, 5, false);
    expect(oldest.lineOpacity).toBeGreaterThanOrEqual(0.22);
    expect(oldest.lineOpacity).toBeLessThanOrEqual(0.38);
    expect(oldest.lineWidth).toBeLessThan(3.25);
  });
});

describe("dwellHeatWeight", () => {
  it("weights long dwells higher than short stops", () => {
    const short = dwellHeatWeight(20 * 60);
    const long = dwellHeatWeight(10 * 3600);
    expect(long).toBeGreaterThan(short);
    expect(short).toBeGreaterThan(0.1);
    expect(long).toBeLessThanOrEqual(1);
  });
});

describe("stopLabelPriority", () => {
  it("prefers selected then hovered then dwell", () => {
    expect(
      stopLabelPriority(100, true, false),
    ).toBeGreaterThan(stopLabelPriority(10_000, false, true));
  });
});