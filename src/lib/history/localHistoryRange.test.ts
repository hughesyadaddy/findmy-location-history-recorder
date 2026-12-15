import { describe, expect, it } from "vitest";
import {
  filterLocationsToRange,
  presetHistoryRange,
} from "@/lib/history/localHistoryRange";
import type { RecorderLocation } from "@/lib/api/types";

function loc(tst: number): RecorderLocation {
  return {
    tst,
    lat: 1,
    lon: 2,
    username: "u",
    device: "findmy",
    topic: "t",
  };
}

describe("presetHistoryRange", () => {
  it("yesterday uses API to = next local midnight (not same date as from)", () => {
    const now = new Date(2026, 11, 15, 10, 30, 0);
    const range = presetHistoryRange("yesterday", undefined, now);
    expect(range.apiFrom).not.toBe(range.apiTo);
    expect(range.apiFrom).toMatch(/^2026-12-14T/);
    expect(range.apiTo).toMatch(/^2026-12-15T/);
    expect(range.fromTst).toBeLessThan(range.toTstExclusive);
  });

  it("custom single day spans local midnight to next midnight", () => {
    const now = new Date(2026, 5, 20, 8, 0, 0);
    const range = presetHistoryRange("custom", "2026-12-14", now);
    expect(range.apiFrom).not.toBe(range.apiTo);
    const dayMs = range.toTstExclusive - range.fromTst;
    expect(dayMs).toBeGreaterThanOrEqual(23 * 3600);
    expect(dayMs).toBeLessThanOrEqual(25 * 3600);
  });

  it("DST spring-forward: yesterday still one local calendar day", () => {
    const now = new Date(2026, 2, 9, 12, 0, 0);
    const range = presetHistoryRange("yesterday", undefined, now);
    const spanHours = (range.toTstExclusive - range.fromTst) / 3600;
    expect(spanHours).toBeGreaterThanOrEqual(23);
    expect(spanHours).toBeLessThanOrEqual(25);
    expect(range.apiFrom).not.toBe(range.apiTo);
  });

  it("today apiTo extends beyond now for Recorder fetch margin", () => {
    const now = new Date(2026, 11, 15, 10, 0, 0);
    const range = presetHistoryRange("today", undefined, now);
    const apiToTst = Date.parse(`${range.apiTo}Z`) / 1000;
    const nowTst = Math.floor(now.getTime() / 1000);
    expect(apiToTst).toBeGreaterThanOrEqual(nowTst);
    expect(range.toTstExclusive).toBeLessThanOrEqual(nowTst + 2);
  });
});

describe("filterLocationsToRange", () => {
  it("keeps only points inside [from, toExclusive)", () => {
    const now = new Date(2026, 11, 14, 18, 0, 0);
    const range = presetHistoryRange("custom", "2026-12-14", now);
    const pts = filterLocationsToRange(
      [
        loc(range.fromTst - 10),
        loc(range.fromTst),
        loc(range.toTstExclusive - 1),
        loc(range.toTstExclusive),
      ],
      range,
    );
    expect(pts.map((p) => p.tst)).toEqual([
      range.fromTst,
      range.toTstExclusive - 1,
    ]);
  });
});