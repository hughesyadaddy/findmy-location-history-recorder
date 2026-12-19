import { toRecorderUtcParam } from "@/lib/api/recorder";
import type { DateRangePreset, DateRangeWindow } from "@/types/contracts";

/** OwnTracks Recorder `from` / `to` query values (UTC wall time, no suffix). */
export interface RecorderDateTimeParams {
  from: string;
  to: string;
}

export interface ResolvedDateRange extends DateRangeWindow {
  recorder: RecorderDateTimeParams;
}

export interface ResolveDateRangeInput {
  preset: DateRangePreset;
  /** Local ISO date (`YYYY-MM-DD`) or date-time for `custom`. */
  from?: string;
  to?: string;
  /** Injection point for tests (defaults to `new Date()`). */
  now?: Date;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local `YYYY-MM-DDTHH:mm:ss` (no timezone suffix). */
export function formatRecorderLocal(date: Date): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  );
}

export function startOfLocalDay(date: Date): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    0,
    0,
    0,
    0,
  );
}

export function endOfLocalDay(date: Date): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    23,
    59,
    59,
    999,
  );
}

function addLocalDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

function parseLocalDateTime(input: string): Date | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const y = Number(dateOnly[1]);
    const m = Number(dateOnly[2]);
    const d = Number(dateOnly[3]);
    const dt = new Date(y, m - 1, d, 0, 0, 0, 0);
    if (
      dt.getFullYear() !== y ||
      dt.getMonth() !== m - 1 ||
      dt.getDate() !== d
    ) {
      return null;
    }
    return dt;
  }

  const dateTime =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(trimmed);
  if (dateTime) {
    const y = Number(dateTime[1]);
    const m = Number(dateTime[2]);
    const d = Number(dateTime[3]);
    const hh = Number(dateTime[4]);
    const mm = Number(dateTime[5]);
    const ss = Number(dateTime[6] ?? "0");
    const dt = new Date(y, m - 1, d, hh, mm, ss, 0);
    if (
      dt.getFullYear() !== y ||
      dt.getMonth() !== m - 1 ||
      dt.getDate() !== d ||
      dt.getHours() !== hh ||
      dt.getMinutes() !== mm ||
      dt.getSeconds() !== ss
    ) {
      return null;
    }
    return dt;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toLocalDateString(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function clampCustomRange(
  fromInput: string | undefined,
  toInput: string | undefined,
  now: Date,
): { from: Date; to: Date; fromKey: string; toKey: string } {
  const todayStart = startOfLocalDay(now);
  let from =
    fromInput !== undefined ? parseLocalDateTime(fromInput) : todayStart;
  let to = toInput !== undefined ? parseLocalDateTime(toInput) : now;

  if (!from) from = todayStart;
  if (!to) to = now;

  if (from.getTime() > to.getTime()) {
    const swap = from;
    from = to;
    to = swap;
  }

  to = new Date(Math.min(to.getTime(), now.getTime()));
  if (from.getTime() > to.getTime()) {
    from = startOfLocalDay(to);
  }

  return {
    from,
    to,
    fromKey: toLocalDateString(from),
    toKey: toLocalDateString(to),
  };
}

/**
 * Resolve a preset (or custom bounds) to unix seconds and Recorder datetime params.
 */
export function resolveDateRange(
  input: ResolveDateRangeInput,
): ResolvedDateRange {
  const now = input.now ?? new Date();
  const nowTst = Math.floor(now.getTime() / 1000);

  switch (input.preset) {
    case "today": {
      const from = startOfLocalDay(now);
      const fromTst = Math.floor(from.getTime() / 1000);
      return {
        preset: "today",
        fromTst,
        toTst: nowTst,
        recorder: {
          from: toRecorderUtcParam(from),
          to: toRecorderUtcParam(now),
        },
      };
    }
    case "yesterday-today": {
      const from = startOfLocalDay(addLocalDays(now, -1));
      const fromTst = Math.floor(from.getTime() / 1000);
      return {
        preset: "yesterday-today",
        fromTst,
        toTst: nowTst,
        recorder: {
          from: toRecorderUtcParam(from),
          to: toRecorderUtcParam(now),
        },
      };
    }
    case "7d-today": {
      const from = startOfLocalDay(addLocalDays(now, -7));
      const fromTst = Math.floor(from.getTime() / 1000);
      return {
        preset: "7d-today",
        fromTst,
        toTst: nowTst,
        recorder: {
          from: toRecorderUtcParam(from),
          to: toRecorderUtcParam(now),
        },
      };
    }
    case "custom": {
      const { from, to, fromKey, toKey } = clampCustomRange(
        input.from,
        input.to,
        now,
      );
      return {
        preset: "custom",
        from: fromKey,
        to: toKey,
        fromTst: Math.floor(from.getTime() / 1000),
        toTst: Math.floor(to.getTime() / 1000),
        recorder: {
          from: toRecorderUtcParam(from),
          to: toRecorderUtcParam(to),
        },
      };
    }
    default: {
      const _exhaustive: never = input.preset;
      return _exhaustive;
    }
  }
}