import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { MAP_LABEL_FONT, MAP_LABEL_FONT_BOLD } from "@/lib/map/fonts";
import { syncHistoryGeoJson } from "@/lib/map/historyLayers";
import type { MapThemeColors } from "@/lib/map/mapColors";

const here = dirname(fileURLToPath(import.meta.url));

describe("historyLayers label fonts", () => {
  it("does not reference glyph stacks that 404 on OpenFreeMap", () => {
    const src = readFileSync(join(here, "historyLayers.ts"), "utf8");
    expect(src).not.toMatch(/Open Sans|Arial Unicode/);
    expect(MAP_LABEL_FONT[0]).toBe("Noto Sans Regular");
    expect(MAP_LABEL_FONT_BOLD[0]).toBe("Noto Sans Bold");
    expect(src).toContain("MAP_LABEL_FONT");
  });
});

describe("syncHistoryGeoJson", () => {
  it("returns style-ready cleanup for teardown", () => {
    const empty = { type: "FeatureCollection" as const, features: [] };
    const data = {
      hotspots: empty,
      stops: empty,
      trips: empty,
      gaps: empty,
      breadcrumbs: empty,
    };
    const colors = { route: "#38BDF8" } as MapThemeColors;
    const listeners: Record<string, Set<() => void>> = {};
    const map = {
      isStyleLoaded: () => false,
      on: vi.fn((event: string, fn: () => void) => {
        listeners[event] ??= new Set();
        listeners[event]!.add(fn);
      }),
      off: vi.fn((event: string, fn: () => void) => {
        listeners[event]?.delete(fn);
      }),
      getSource: () => ({ setData: vi.fn() }),
      getLayer: () => undefined,
    };

    const cleanup = syncHistoryGeoJson(map as never, data, colors, "light");
    expect(typeof cleanup).toBe("function");
    expect(map.on).toHaveBeenCalled();
    cleanup();
    expect(map.off).toHaveBeenCalled();
  });
});