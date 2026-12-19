// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { BottomSheet, BOTTOM_SHEET_SCROLL_PADDING_CLASS } from "./BottomSheet";

describe("BottomSheet", () => {
  it("renders unified header, peek metadata, and safe-area scroll padding", () => {
    render(
      <BottomSheet barPeek="3 people · Tap to browse">
        <p>Panel body</p>
      </BottomSheet>,
    );

    const root = document.querySelector("[data-testid='bottom-sheet']");
    expect(root?.getAttribute("data-sheet-peek")).toBe("3 people · Tap to browse");

    expect(document.querySelector("[data-sheet-header]")).toBeTruthy();
    expect(document.querySelector("[data-sheet-drag-pill]")).toBeTruthy();
    expect(document.querySelector("[data-sheet-chevron]")).toBeTruthy();

    const scroll = document.querySelector("[data-sheet-scroll]") as HTMLElement;
    expect(scroll).toBeTruthy();
    expect(scroll.className).toContain(BOTTOM_SHEET_SCROLL_PADDING_CLASS);

    expect(screen.getByLabelText("Drag to resize panel")).toBeTruthy();
    expect(screen.getByLabelText("Minimize panel")).toBeTruthy();
    expect(screen.getByText("Panel body")).toBeTruthy();
  });
});