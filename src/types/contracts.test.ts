import { describe, expect, it } from "vitest";
import type { DateRangePreset, PlaceCategory, UrlState } from "./contracts";

describe("contracts", () => {
  it("exports stable UrlState shape", () => {
    const state: UrlState = {
      personId: null,
      range: "today",
      selectedId: null,
      mock: false,
    };
    expect(state.range).toBe("today");
  });

  it("includes all 18 place categories in the union", () => {
    const categories: PlaceCategory[] = [
      "home",
      "work",
      "gym",
      "church",
      "grocery",
      "restaurant",
      "cafe",
      "bar",
      "school",
      "hospital",
      "park",
      "shopping",
      "hotel",
      "transit",
      "gas",
      "office",
      "residential",
      "place",
    ];
    expect(categories).toHaveLength(18);
  });

  it("accepts date range presets", () => {
    const presets: DateRangePreset[] = [
      "today",
      "yesterday-today",
      "7d-today",
      "custom",
    ];
    expect(presets).toContain("yesterday-today");
  });
});