import { describe, expect, it } from "vitest";
import { toRecorderUtcParam } from "@/lib/api/recorder";
import { resolveDateRange, startOfLocalDay } from "./ranges";

describe("resolveDateRange", () => {
  const now = new Date(2025, 11, 19, 15, 30, 45);

  it("resolves today from local midnight to now with UTC recorder params", () => {
    const resolved = resolveDateRange({ preset: "today", now });
    expect(resolved.preset).toBe("today");
    expect(resolved.fromTst).toBe(
      Math.floor(startOfLocalDay(now).getTime() / 1000),
    );
    expect(resolved.toTst).toBe(Math.floor(now.getTime() / 1000));
    expect(resolved.recorder.from).toBe(toRecorderUtcParam(startOfLocalDay(now)));
    expect(resolved.recorder.to).toBe(toRecorderUtcParam(now));
  });

  it("resolves yesterday-today from yesterday 00:00 to now", () => {
    const resolved = resolveDateRange({ preset: "yesterday-today", now });
    expect(resolved.preset).toBe("yesterday-today");
    const spanHours = (resolved.toTst - resolved.fromTst) / 3600;
    expect(spanHours).toBeGreaterThan(39);
    expect(spanHours).toBeLessThan(40);
  });

  it("resolves 7d-today from seven local midnights ago", () => {
    const resolved = resolveDateRange({ preset: "7d-today", now });
    expect(resolved.preset).toBe("7d-today");
    expect(resolved.recorder.to).toBe(toRecorderUtcParam(now));
  });

  it("resolves custom range with swapped bounds when from > to", () => {
    const resolved = resolveDateRange({
      preset: "custom",
      from: "2025-12-19T14:00:00",
      to: "2025-12-19T08:00:00",
      now,
    });
    const earlier = new Date(2025, 11, 19, 8, 0, 0);
    const later = new Date(2025, 11, 19, 14, 0, 0);
    expect(resolved.preset).toBe("custom");
    expect(resolved.from).toBe("2025-12-19");
    expect(resolved.to).toBe("2025-12-19");
    expect(resolved.recorder.from).toBe(toRecorderUtcParam(earlier));
    expect(resolved.recorder.to).toBe(toRecorderUtcParam(later));
  });

  it("clamps custom to end at now when to is in the future", () => {
    const resolved = resolveDateRange({
      preset: "custom",
      from: "2025-12-10",
      to: "2025-12-25",
      now,
    });
    expect(resolved.toTst).toBe(Math.floor(now.getTime() / 1000));
    expect(resolved.recorder.to).toBe(toRecorderUtcParam(now));
  });

  it("formats today bounds as UTC when local TZ is America/New_York (UTC-5)", () => {
    const previousTz = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const estNow = new Date(2026, 11, 19, 10, 20, 45);
      const resolved = resolveDateRange({ preset: "today", now: estNow });
      expect(resolved.recorder.from).toBe("2026-12-19T05:00:00");
      expect(resolved.recorder.to).toBe("2026-12-19T15:20:45");
      expect(resolved.fromTst).toBe(
        Math.floor(startOfLocalDay(estNow).getTime() / 1000),
      );
      expect(resolved.toTst).toBe(Math.floor(estNow.getTime() / 1000));
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
  });
});