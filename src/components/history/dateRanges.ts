import { endOfDay, format, startOfDay, subDays } from "date-fns";

export type RangePreset = "today" | "yesterday" | "last7" | "custom";

export function presetRange(preset: RangePreset): { from: Date; to: Date } {
  const now = new Date();
  if (preset === "today") {
    return { from: startOfDay(now), to: endOfDay(now) };
  }
  if (preset === "yesterday") {
    const y = subDays(now, 1);
    return { from: startOfDay(y), to: endOfDay(y) };
  }
  if (preset === "last7") {
    return { from: startOfDay(subDays(now, 6)), to: endOfDay(now) };
  }
  return { from: startOfDay(now), to: endOfDay(now) };
}

export function toRecorderDateParam(d: Date): string {
  return format(d, "yyyy-MM-dd");
}