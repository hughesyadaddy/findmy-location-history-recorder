// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AppHeader } from "./AppHeader";
import {
  HEADER_SEARCH_DROPDOWN_MOBILE_ANCHOR_CLASS,
} from "./appHeaderSearchDropdown";
import type { PersonSummary } from "@/types/contracts";

vi.mock("@/lib/config", () => ({
  apiUrl: (path: string) => path,
}));

const samplePeople: PersonSummary[] = [
  {
    key: "u/device-a",
    username: "u",
    device: "device-a",
    displayName: "River Alpha",
    last: null,
  },
  {
    key: "u/device-b",
    username: "u",
    device: "device-b",
    displayName: "River Beta",
    last: null,
  },
];

describe("AppHeader search dropdown", () => {
  it("anchors the listbox to the glass nav bar with mobile full-width classes", () => {
    render(
      <AppHeader
        mock={false}
        onFitAll={() => {}}
        people={samplePeople}
        searchQuery="river"
        onSearchQueryChange={() => {}}
      />,
    );

    fireEvent.focus(screen.getByRole("combobox"));
    const listbox = screen.getByTestId("header-search-listbox");
    const nav = document.querySelector(".c2-glass-nav");

    expect(nav).toBeTruthy();
    expect(nav?.contains(listbox)).toBe(true);
    expect(listbox.getAttribute("data-anchor")).toBe("glass-nav");
    for (const token of HEADER_SEARCH_DROPDOWN_MOBILE_ANCHOR_CLASS.split(/\s+/)) {
      expect(listbox.className).toContain(token);
    }
    expect(listbox.style.overscrollBehavior).toBe("contain");
    expect(screen.getByRole("option", { name: /River Alpha/i })).toBeTruthy();
  });
});