import { describe, expect, it } from "vitest";
import {
  isStyleSpecification,
  OPENFREEMAP_FIORD_STYLE,
  OPENFREEMAP_LIBERTY_STYLE,
  resolveMapStyle,
} from "@/lib/map/style";

describe("resolveMapStyle", () => {
  it("uses OpenFreeMap Liberty in light mode (including mock)", () => {
    const style = resolveMapStyle({ theme: "light", mock: true });
    expect(isStyleSpecification(style)).toBe(false);
    expect(style).toBe(OPENFREEMAP_LIBERTY_STYLE);
    expect(String(style)).toContain("openfreemap.org");
    expect(String(style)).toContain("liberty");
  });

  it("uses OpenFreeMap Fiord in dark mode (including mock)", () => {
    const style = resolveMapStyle({ theme: "dark", mock: true });
    expect(isStyleSpecification(style)).toBe(false);
    expect(style).toBe(OPENFREEMAP_FIORD_STYLE);
    expect(String(style)).toContain("fiord");
  });
});