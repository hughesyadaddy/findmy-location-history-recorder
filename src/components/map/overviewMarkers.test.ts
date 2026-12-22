import { describe, expect, it } from "vitest";
import { suppressOverviewPersonMarkers } from "./overviewMarkers";

describe("suppressOverviewPersonMarkers", () => {
  it("is true in history mode with a selected person", () => {
    expect(suppressOverviewPersonMarkers(true, "alice/device")).toBe(true);
  });

  it("is false in overview mode", () => {
    expect(suppressOverviewPersonMarkers(false, "alice/device")).toBe(false);
    expect(suppressOverviewPersonMarkers(false, null)).toBe(false);
  });

  it("is false in history mode without a selected key", () => {
    expect(suppressOverviewPersonMarkers(true, null)).toBe(false);
  });
});