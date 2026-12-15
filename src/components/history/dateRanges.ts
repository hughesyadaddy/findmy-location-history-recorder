import { endOfDay, startOfDay, subDays } from "date-fns";

export type RangePreset = "today" | "yesterday" | "last7" | "custom";

/** @deprecated use presetHistoryRange for history API */
export function presetRange(
  preset: RangePreset,
  customDate?: string,
): { from: Date; to: Date } {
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
  if (preset === "custom" && customDate) {
    const d = new Date(`${customDate}T12:00:00`);
    return { from: startOfDay(d), to: endOfDay(d) };
  }
  return { from: startOfDay(now), to: endOfDay(now) };
}

export {
  presetHistoryRange,
  filterLocationsToRange,
  type HistoryLocalRange,
} from "@/lib/history/localHistoryRange";
export { toRecorderUtcParam } from "@/lib/history/recorderTimeParam";