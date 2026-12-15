import { describe, expect, it, vi, afterEach } from "vitest";
import { formatLastSeen, normalizeTst } from "@/lib/time";

describe("normalizeTst", () => {
  it("converts millisecond timestamps to seconds", () => {
    expect(normalizeTst(1_700_000_000_000)).toBe(1_700_000_000);
  });
});

describe("formatLastSeen", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("never shows future relative times", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
    const now = Math.floor(Date.now() / 1000);
    expect(formatLastSeen(now + 600)).toBe("just now");
    expect(formatLastSeen(now - 300)).toBe("5 min ago");
    expect(formatLastSeen(undefined)).toBe("—");
    expect(formatLastSeen(NaN)).toBe("—");
  });
});