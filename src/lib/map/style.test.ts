import { describe, expect, it } from "vitest";
import {
  ABYSS_FALLBACK_STYLE,
  isStyleSpecification,
  resolveMapStyle,
} from "@/lib/map/style";
import { C2_ABYSS } from "@/lib/map/constants";

describe("resolveMapStyle", () => {
  it("uses abyss fallback in mock/offline mode", () => {
    const style = resolveMapStyle({ mock: true });
    expect(isStyleSpecification(style)).toBe(true);
    const spec = style as typeof ABYSS_FALLBACK_STYLE;
    expect(spec.version).toBe(8);
    const bg = spec.layers.find((l) => l.id === "background");
    const paint = bg?.paint as { "background-color"?: string } | undefined;
    expect(paint?.["background-color"]).toBe(C2_ABYSS);
  });

  it("returns network URL when not offline", () => {
    const style = resolveMapStyle({});
    expect(typeof style).toBe("string");
    expect(String(style)).toContain("openfreemap");
  });
});