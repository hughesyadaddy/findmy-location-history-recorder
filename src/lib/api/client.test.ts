import { describe, expect, it } from "vitest";
import { presetHistoryRange } from "@/components/history/dateRanges";
import { mockRecorderClient } from "@/lib/api/client";
import { DEVICE_NAME } from "@/lib/config";
import { resetMockStore } from "@/lib/mock/store";

describe("mock recorder client", () => {
  it("fetchLocations returns points for today preset", async () => {
    resetMockStore();
    const now = new Date(2026, 11, 15, 14, 0, 0);
    const range = presetHistoryRange("today", undefined, now);
    expect(range.apiFrom).not.toBe(range.apiTo);
    const data = await mockRecorderClient.fetchLocations({
      user: "friend01",
      device: DEVICE_NAME,
      from: range.apiFrom,
      to: range.apiTo,
      format: "json",
    });
    expect(data.length).toBeGreaterThan(3);
  });
});