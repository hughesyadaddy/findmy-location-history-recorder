import { describe, expect, it } from "vitest";
import {
  formatRecorderLocal,
  resolveDateRange,
  startOfLocalDay,
} from "./ranges";

describe("resolveDateRange", () => {
  const now = new Date(2025, 11, 19, 15, 30, 45);

  it("resolves today from local midnight to now", () => {
    const resolved = resolveDateRange({ preset: "today", now });
    expect(resolved.preset).toBe("today");
    expect(resolved.fromTst).toBe(
      Math.floor(startOfLocalDay(now).getTime() / 1000),
    );
    expect(resolved.toTst).toBe(Math.floor(now.getTime() / 1000));
    expect(resolved.recorder.from).toBe("2025-12-19T00:00:00");
    expect(resolved.recorder.to).toBe("2025-12-19T15:30:45");
  });

  it("resolves yesterday-today from yesterday 00:00 to now", () => {
    const resolved = resolveDateRange({ preset: "yesterday-today", now });
    expect(resolved.preset).toBe("yesterday-today");
    expect(resolved.recorder.from).toBe("2025-12-18T00:00:00");
    expect(resolved.recorder.to).toBe("2025-12-19T15:30:45");
    const spanHours =
      (resolved.toTst - resolved.fromTst) / 3600;
    expect(spanHours).toBeGreaterThan(39);
    expect(spanHours).toBeLessThan(40);
  });

  it("resolves 7d-today from seven local midnights ago", () => {
    const resolved = resolveDateRange({ preset: "7d-today", now });
    expect(resolved.preset).toBe("7d-today");
    expect(resolved.recorder.from).toBe("2025-12-12T00:00:00");
    expect(resolved.recorder.to).toBe("2025-12-19T15:30:45");
  });

  it("resolves custom range with swapped bounds when from > to", () => {
    const resolved = resolveDateRange({
      preset: "custom",
      from: "2025-12-19T14:00:00",
      to: "2025-12-19T08:00:00",
      now,
    });
    expect(resolved.preset).toBe("custom");
    expect(resolved.from).toBe("2025-12-19");
    expect(resolved.to).toBe("2025-12-19");
    expect(resolved.recorder.from).toBe("2025-12-19T08:00:00");
    expect(resolved.recorder.to).toBe("2025-12-19T14:00:00");
  });

  it("clamps custom to end at now when to is in the future", () => {
    const resolved = resolveDateRange({
      preset: "custom",
      from: "2025-12-10",
      to: "2025-12-25",
      now,
    });
    expect(resolved.toTst).toBe(Math.floor(now.getTime() / 1000));
    expect(resolved.recorder.to).toBe(formatRecorderLocal(now));
  });
});