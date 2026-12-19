import { describe, expect, it } from "vitest";
import { shouldShowPersonHistorySkeleton } from "./personPanelState";

describe("shouldShowPersonHistorySkeleton", () => {
  it("does not show skeleton when history failed with an error", () => {
    expect(
      shouldShowPersonHistorySkeleton({
        selectedKey: "alice/findmy",
        rosterReady: true,
        historyOpen: true,
        historyReady: true,
        historyError: "user and device are required",
      }),
    ).toBe(false);
  });

  it("shows skeleton while history is loading", () => {
    expect(
      shouldShowPersonHistorySkeleton({
        selectedKey: "alice/findmy",
        rosterReady: true,
        historyOpen: true,
        historyReady: false,
        historyError: null,
      }),
    ).toBe(true);
  });
});