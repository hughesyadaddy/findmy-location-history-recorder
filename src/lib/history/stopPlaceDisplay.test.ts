import { describe, expect, it } from "vitest";
import type { ResolvedStopPlace } from "@/lib/api/places";
import {
  formatStopPeekTitle,
  formatStopPlaceDisplay,
} from "@/lib/history/stopPlaceDisplay";

const gym: ResolvedStopPlace = {
  name: "Equinox SoHo",
  category: "gym",
  categoryLabel: "Gym",
  address: "69 Mercer St, New York",
  nearby: [],
  source: "google",
  confidence: "high",
};

const gymMedium: ResolvedStopPlace = {
  ...gym,
  confidence: "medium",
};

const home: ResolvedStopPlace = {
  name: "Home",
  category: "home",
  categoryLabel: "Home",
  address: "1420 Pine St",
  nearby: [],
  source: "inferred",
  confidence: "high",
};

describe("stopPlaceDisplay", () => {
  it("formats named venue with category and address", () => {
    const d = formatStopPlaceDisplay("47.60,-122.33", gym, false);
    expect(d.title).toBe("Equinox SoHo");
    expect(d.categoryLabel).toBe("Gym");
    expect(d.addressLine).toBe("69 Mercer St, New York");
  });

  it("prefixes medium-confidence google hits with Near", () => {
    const d = formatStopPlaceDisplay("coords", gymMedium, false);
    expect(d.title).toBe("Near Equinox SoHo");
  });

  it("shows override names without Near prefix", () => {
    const d = formatStopPlaceDisplay("coords", {
      ...gym,
      source: "override",
      confidence: "high",
      overrideId: 1,
    }, false);
    expect(d.title).toBe("Equinox SoHo");
  });

  it("uses address when name is null", () => {
    const d = formatStopPlaceDisplay("coords", {
      ...gym,
      name: null,
      category: "residential",
      categoryLabel: "Residential",
    }, false);
    expect(d.title).toBe("69 Mercer St, New York");
    expect(d.categoryLabel).toBe("Residential");
  });

  it("uses nearby when name and address missing", () => {
    const d = formatStopPlaceDisplay("coords", {
      name: null,
      category: "place",
      categoryLabel: "Place",
      address: null,
      nearby: [
        {
          name: "Starbucks",
          category: "cafe",
          categoryLabel: "Cafe",
          distanceM: 30,
        },
      ],
      source: "fallback",
      confidence: "low",
    }, false);
    expect(d.title).toBe("Near Starbucks");
    expect(d.categoryLabel).toBe("Cafe");
  });

  it("falls back to placeLabel while loading", () => {
    const d = formatStopPlaceDisplay("Old label", undefined, true);
    expect(d.loadingFallback).toContain("Old label");
    expect(d.title).toBe("Old label");
  });

  it("formats peek title for stops", () => {
    expect(formatStopPeekTitle(home, "coords")).toBe("Home");
    expect(formatStopPeekTitle(gym, "coords")).toBe("Equinox SoHo · Gym");
    expect(formatStopPeekTitle(undefined, "47.60,-122.33")).toBe("47.60,-122.33");
  });
});