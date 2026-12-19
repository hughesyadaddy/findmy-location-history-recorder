import { describe, expect, it } from "vitest";
import {
  getMock30DayLocations,
  getMockPeopleList,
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
});