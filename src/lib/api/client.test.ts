import { describe, expect, it } from "vitest";
import { mockRecorderClient } from "@/lib/api/client";
import { DEVICE_NAME } from "@/lib/config";
import { resetMockStore } from "@/lib/mock/store";
import { toRecorderDateParam } from "@/components/history/dateRanges";
import { presetRange } from "@/components/history/dateRanges";

describe("mock recorder client", () => {
  it("fetchLocations returns points for today preset", async () => {
    resetMockStore();
    const range = presetRange("today");
    const data = await mockRecorderClient.fetchLocations({
      user: "friend01",
      device: DEVICE_NAME,
      from: toRecorderDateParam(range.from),
      to: toRecorderDateParam(range.to),
      format: "json",
    });
    expect(data.length).toBeGreaterThan(3);
  });
});