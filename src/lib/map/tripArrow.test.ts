import { describe, expect, it } from "vitest";
import {
  TRIP_ARROW_ICON_SIZE_STOPS,
  TRIP_ARROW_MAX_ICON_SIZE,
  TRIP_ARROW_SPRITE_SIZE,
  tripArrowChevronGeometry,
  tripsArrowsLayerLayout,
} from "@/lib/map/tripArrow";

describe("tripsArrowsLayerLayout", () => {
  it("aligns chevrons along the route line without flipping upright", () => {
    expect(tripsArrowsLayerLayout["symbol-placement"]).toBe("line");
    expect(tripsArrowsLayerLayout["icon-rotation-alignment"]).toBe("map");
    expect(tripsArrowsLayerLayout["icon-pitch-alignment"]).toBe("map");
    expect(tripsArrowsLayerLayout["icon-keep-upright"]).toBe(false);
    expect(tripsArrowsLayerLayout["icon-rotate"]).toBe(0);
  });

  it("uses compact inline chevrons with comfortable spacing", () => {
    for (const iconSize of TRIP_ARROW_ICON_SIZE_STOPS) {
      expect(iconSize).toBeLessThanOrEqual(TRIP_ARROW_MAX_ICON_SIZE);
      expect(iconSize * TRIP_ARROW_SPRITE_SIZE).toBeLessThanOrEqual(12);
    }
    expect(tripsArrowsLayerLayout["symbol-spacing"]).toBeGreaterThanOrEqual(95);
  });
});

describe("tripArrowChevronGeometry", () => {
  it("points along +X with vertical symmetry", () => {
    const g = tripArrowChevronGeometry(TRIP_ARROW_SPRITE_SIZE);
    const midY = TRIP_ARROW_SPRITE_SIZE / 2;

    expect(g.tip.x).toBeGreaterThan(g.tail.x);
    expect(g.tip.y).toBe(midY);
    expect(g.tail.y).toBe(midY);
    expect(g.top.y + g.bottom.y).toBe(midY * 2);
    expect(g.top.x).toBe(g.bottom.x);
    expect(g.tip.y - g.top.y).toBe(g.bottom.y - g.tip.y);
  });
});