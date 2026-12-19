import { describe, expect, it } from "vitest";
import { haversineMeters } from "@/lib/geo/distance";
import { STOP_RADIUS_M } from "@/lib/track/constants";
import {
  getMock30DayLocations,
  getMockPeopleList,
  getMockPeopleRecords,
  resetMockData,
} from "@/lib/mock/data";

describe("mock data", () => {
  it("includes featured accented display names", () => {
    resetMockData();
    const keys = getMockPeopleList();
    expect(keys.length).toBeGreaterThanOrEqual(3);
    const history = getMock30DayLocations("friend01", "findmy");
    expect(history.length).toBeGreaterThan(50);
    const names = new Set(history.map((p) => p.name));
    expect(names.has("José Müller")).toBe(true);
  });

  it("rebuilds deterministically after reset", () => {
    resetMockData();
    const a = getMock30DayLocations("friend02", "findmy").length;
    resetMockData();
    const b = getMock30DayLocations("friend02", "findmy").length;
    expect(a).toBe(b);
  });

  it("keeps each live pin near the latest history fix", () => {
    resetMockData();
    const now = Math.floor(Date.now() / 1000);
    for (const person of getMockPeopleRecords()) {
      const history = getMock30DayLocations(person.user, person.device);
      const lastHist = [...history]
        .filter((p) => p.tst <= now)
        .sort((a, b) => a.tst - b.tst)
        .at(-1);
      expect(lastHist).toBeDefined();
      const distM = haversineMeters(
        person.last.lat,
        person.last.lon,
        lastHist!.lat,
        lastHist!.lon,
      );
      expect(distM).toBeLessThanOrEqual(STOP_RADIUS_M);
    }
  });
});