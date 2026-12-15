import { describe, expect, it } from "vitest";
import {
  parseRecorderBoundParam,
  toRecorderUtcParam,
} from "@/lib/history/recorderTimeParam";

describe("recorderTimeParam", () => {
  it("round-trips UTC ISO seconds", () => {
    const d = new Date(Date.UTC(2026, 11, 15, 5, 0, 0));
    const param = toRecorderUtcParam(d);
    expect(param).toBe("2026-12-15T05:00:00");
    expect(parseRecorderBoundParam(param)).toBe(
      Math.floor(d.getTime() / 1000),
    );
  });
});