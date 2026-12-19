import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MAP_LABEL_FONT, MAP_LABEL_FONT_BOLD } from "@/lib/map/fonts";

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