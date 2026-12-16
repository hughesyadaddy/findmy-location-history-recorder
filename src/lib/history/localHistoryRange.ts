import { addDays, startOfDay, subDays } from "date-fns";
import type { RecorderLocation } from "@/lib/api/types";
import type { RangePreset } from "@/components/history/dateRanges";
import { toRecorderUtcParam } from "@/lib/history/recorderTimeParam";
import type { HistoryRangeParam } from "@/lib/urlState";

/** Extra window on API `to` so Recorder returns points up to “now”. */
export const RECORDER_FETCH_MARGIN_SEC = 300;

export type HistoryLocalRange = {
  from: Date;
  /** Exclusive end for client-side tst filter. */
  toExclusive: Date;
  fromTst: number;
  toTstExclusive: number;
  apiFrom: string;
  apiTo: string;
};

function dateToTst(d: Date): number {
  return Math.floor(d.getTime() / 1000);
}

export function presetHistoryRange(
  preset: RangePreset,
  customDate?: string,
  now: Date = new Date(),
): HistoryLocalRange {
  let from: Date;
  let toExclusive: Date;
  let apiToDate: Date;

  if (preset === "today") {
    from = startOfDay(now);
    apiToDate = new Date(now.getTime() + RECORDER_FETCH_MARGIN_SEC * 1000);
    toExclusive = new Date(now.getTime() + 1000);
  } else if (preset === "yesterday") {
    from = startOfDay(subDays(now, 1));
    toExclusive = startOfDay(now);
    apiToDate = toExclusive;
  } else if (preset === "last7") {
    from = startOfDay(subDays(now, 6));
    apiToDate = new Date(now.getTime() + RECORDER_FETCH_MARGIN_SEC * 1000);
    toExclusive = new Date(now.getTime() + 1000);
  } else if (preset === "custom" && customDate) {
    const anchor = new Date(`${customDate}T12:00:00`);
    from = startOfDay(anchor);
    toExclusive = startOfDay(addDays(anchor, 1));
    apiToDate = toExclusive;
  } else if (preset === "customSpan" && customDate) {
    const [startDay, endDay] = customDate.split("~");
    const startAnchor = new Date(`${startDay}T12:00:00`);
    const endAnchor = new Date(`${endDay}T12:00:00`);
    from = startOfDay(startAnchor);
    toExclusive = startOfDay(addDays(endAnchor, 1));
    apiToDate = toExclusive;
  } else {
    from = startOfDay(now);
    apiToDate = new Date(now.getTime() + RECORDER_FETCH_MARGIN_SEC * 1000);
    toExclusive = new Date(now.getTime() + 1000);
  }

  return {
    from,
    toExclusive,
    fromTst: dateToTst(from),
    toTstExclusive: dateToTst(toExclusive),
    apiFrom: toRecorderUtcParam(from),
    apiTo: toRecorderUtcParam(apiToDate),
  };
}

export function historyRangeFromParam(
  h: HistoryRangeParam,
  now: Date = new Date(),
): HistoryLocalRange {
  if (h === "today") return presetHistoryRange("today", undefined, now);
  if (h === "yesterday") return presetHistoryRange("yesterday", undefined, now);
  if (h === "7d") return presetHistoryRange("last7", undefined, now);
  if (typeof h === "object" && "day" in h) {
    return presetHistoryRange("custom", h.day, now);
  }
  if (typeof h === "object" && "span" in h) {
    return presetHistoryRange(
      "customSpan",
      `${h.span.from}~${h.span.to}`,
      now,
    );
  }
  return presetHistoryRange("today", undefined, now);
}

export function filterLocationsToRange(
  locations: RecorderLocation[],
  range: HistoryLocalRange,
): RecorderLocation[] {
  return locations
    .filter(
      (p) =>
        p.tst >= range.fromTst &&
        p.tst < range.toTstExclusive,
    )
    .sort((a, b) => a.tst - b.tst);
}