import { describe, expect, it } from "vitest";
import {
  buildCartoDarkStyle,
  buildCartoVoyagerStyle,
  isStyleSpecification,
  resolveMapStyle,
} from "@/lib/map/style";

describe("resolveMapStyle", () => {
  it("uses CARTO Voyager in light mode (including mock)", () => {
    const style = resolveMapStyle({ theme: "light", mock: true });
    expect(isStyleSpecification(style)).toBe(true);
    const spec = style as ReturnType<typeof buildCartoVoyagerStyle>;
    expect(spec.sources["carto-voyager"]).toBeDefined();
    const tiles = spec.sources["carto-voyager"] as { tiles: string[] };
    expect(tiles.tiles.some((t) => t.includes("voyager"))).toBe(true);
    expect(tiles.tiles.length).toBe(4);
  });

  it("uses CARTO dark raster in dark mode (including mock)", () => {
    const style = resolveMapStyle({ theme: "dark", mock: true });
    expect(isStyleSpecification(style)).toBe(true);
    const spec = style as ReturnType<typeof buildCartoDarkStyle>;
    expect(spec.sources["carto-dark"]).toBeDefined();
    const tiles = spec.sources["carto-dark"] as { tiles: string[] };
    expect(tiles.tiles.some((t) => t.includes("dark_all"))).toBe(true);
  });
});