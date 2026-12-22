import { describe, expect, it, vi, afterEach } from "vitest";
import { createRef } from "react";
import { measureHudInsets } from "@/hooks/useHudInsets";

function mockRect(partial: Partial<DOMRect>): DOMRect {
  return {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    left: 0,
    bottom: 0,
    right: 0,
    toJSON: () => ({}),
    ...partial,
  } as DOMRect;
}

describe("measureHudInsets", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses panel rect.right for left inset (includes outer margin)", () => {
    const header = createRef<HTMLElement>();
    const panel = createRef<HTMLElement>();
    const sheet = createRef<HTMLElement>();

    const headerEl = { getBoundingClientRect: () => mockRect({ height: 64 }) };
    const panelEl = { getBoundingClientRect: () => mockRect({ width: 320, right: 352 }) };
    const sheetEl = { getBoundingClientRect: () => mockRect({ height: 180 }) };

    header.current = headerEl as HTMLElement;
    panel.current = panelEl as HTMLElement;
    sheet.current = sheetEl as HTMLElement;

    expect(measureHudInsets({ header, panel, sheet })).toEqual({
      top: 64,
      bottom: 180,
      left: 352,
      right: 0,
    });
  });

  it("returns zero insets when HUD elements are absent", () => {
    expect(measureHudInsets({})).toEqual({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
    });
  });
});