import { describe, expect, it } from "vitest";
import {
  activeIndexAfterQueryChange,
  nextKeyboardIndex,
} from "./keyboardNavigation";

describe("keyboard navigation", () => {
  it("wraps ArrowDown and ArrowUp across item boundaries", () => {
    expect(nextKeyboardIndex(0, "down", 3)).toBe(1);
    expect(nextKeyboardIndex(2, "down", 3)).toBe(0);
    expect(nextKeyboardIndex(0, "up", 3)).toBe(2);
    expect(nextKeyboardIndex(1, "up", 3)).toBe(0);
  });

  it("returns -1 when list is empty", () => {
    expect(nextKeyboardIndex(0, "down", 0)).toBe(-1);
    expect(activeIndexAfterQueryChange(0)).toBe(-1);
  });

  it("resets to first item when query changes and items exist", () => {
    expect(activeIndexAfterQueryChange(5)).toBe(0);
  });
});