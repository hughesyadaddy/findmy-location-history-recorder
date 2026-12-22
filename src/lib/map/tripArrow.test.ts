import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { TRIP_ARROW_IMAGE } from "@/lib/map/constants";
import {
  TRIP_ARROW_ICON_SIZE_STOPS,
  TRIP_ARROW_MAX_ICON_SIZE,
  TRIP_ARROW_PIXEL_RATIO,
  TRIP_ARROW_SPRITE_SIZE,
  registerTripArrowImage,
  tripArrowChevronGeometry,
  tripsArrowsLayerLayout,
} from "@/lib/map/tripArrow";

function mockMap() {
  const images = new Map<string, unknown>();
  return {
    hasImage: vi.fn((id: string) => images.has(id)),
    addImage: vi.fn((id: string, data: unknown) => {
      images.set(id, data);
    }),
    updateImage: vi.fn((id: string, data: unknown) => {
      images.set(id, data);
    }),
    removeImage: vi.fn((id: string) => {
      images.delete(id);
    }),
    images,
  };
}

function stubDocumentCanvas() {
  const pixelW = TRIP_ARROW_SPRITE_SIZE * TRIP_ARROW_PIXEL_RATIO;
  const imageData = {
    width: pixelW,
    height: pixelW,
    data: new Uint8ClampedArray(pixelW * pixelW * 4),
  };
  const ctx = {
    scale: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    getImageData: vi.fn(() => imageData),
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 0,
    lineJoin: "",
    lineCap: "",
  };
  vi.stubGlobal("document", {
    createElement: (tag: string) => {
      if (tag !== "canvas") return {};
      return {
        width: 0,
        height: 0,
        getContext: () => ctx,
      };
    },
  });
}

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

describe("registerTripArrowImage", () => {
  beforeEach(() => {
    stubDocumentCanvas();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("no-ops duplicate registration for the same theme", () => {
    const map = mockMap();
    registerTripArrowImage(map as never, "light");
    expect(map.addImage).toHaveBeenCalledTimes(1);
    registerTripArrowImage(map as never, "light");
    expect(map.addImage).toHaveBeenCalledTimes(1);
    expect(map.updateImage).not.toHaveBeenCalled();
  });

  it("updates image when theme changes", () => {
    const map = mockMap();
    registerTripArrowImage(map as never, "light");
    registerTripArrowImage(map as never, "dark");
    expect(map.updateImage).toHaveBeenCalledWith(
      TRIP_ARROW_IMAGE,
      expect.any(Object),
    );
    expect(map.removeImage).not.toHaveBeenCalled();
  });
});