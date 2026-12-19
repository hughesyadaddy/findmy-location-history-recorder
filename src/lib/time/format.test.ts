import { describe, expect, it } from "vitest";
import {
  formatDistanceImperial,
  formatDwellDuration,
  formatHotspotVisitLabel,
  formatRelativeLastSeen,
} from "./format";

describe("format helpers", () => {
  const now = new Date("2025-12-19T15:00:00");

  it("formats relative last seen in minutes and hours", () => {
    const nowTst = Math.floor(now.getTime() / 1000);
    expect(formatRelativeLastSeen(nowTst - 120, now)).toBe("2m ago");
    expect(formatRelativeLastSeen(nowTst - 3600 * 3, now)).toBe("3h ago");
  });

  it("formats dwell duration", () => {
    expect(formatDwellDuration(3600 + 24 * 60)).toBe("1h 24m");
    expect(formatDwellDuration(45 * 60)).toBe("45m");
  });

  it("formats imperial distance", () => {
    expect(formatDistanceImperial(1609.344 * 1.4)).toBe("1.4 mi");
    expect(formatDistanceImperial(50)).toBe("164 ft");
  });

  it("formats hotspot visit label", () => {
    expect(formatHotspotVisitLabel(14)).toBe("Visited 14 days in 30d");
    expect(formatHotspotVisitLabel(1)).toBe("Visited 1 day in 30d");
  });
});