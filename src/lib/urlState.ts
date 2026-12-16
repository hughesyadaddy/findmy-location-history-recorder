import {
  type PersonDirectoryEntry,
  resolvePersonParam,
} from "@/lib/search/personDirectory";

export type { PersonDirectoryEntry };

/**
 * URL query params (minimal view state):
 * - p = person device key (user/device), URL-encoded
 * - h = today | yesterday | 7d | YYYY-MM-DD | YYYY-MM-DD~YYYY-MM-DD
 * - s = timeline row id (only with h)
 * - mock = 1 (optional)
 */

export type HistoryRangeParam =
  | "today"
  | "yesterday"
  | "7d"
  | { day: string }
  | { span: { from: string; to: string } };

export type AppUrlState = {
  p: string | null;
  h: HistoryRangeParam | null;
  s: string | null;
  mock: boolean;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const EMPTY_URL_STATE: AppUrlState = {
  p: null,
  h: null,
  s: null,
  mock: false,
};

export function parseUrlSearch(input: string): AppUrlState {
  const raw = input.startsWith("?") ? input.slice(1) : input;
  const sp = new URLSearchParams(raw);
  const mock = sp.get("mock") === "1";

  let p: string | null = sp.get("p");
  if (p) {
    try {
      p = decodeURIComponent(p);
    } catch {
      p = null;
    }
    if (p && !p.trim()) p = null;
  }

  let h: HistoryRangeParam | null = null;
  const hRaw = sp.get("h")?.trim();
  if (hRaw) {
    if (hRaw === "today" || hRaw === "yesterday" || hRaw === "7d") {
      h = hRaw;
    } else if (hRaw.includes("~")) {
      const [from, to] = hRaw.split("~", 2);
      if (from && to && DATE_RE.test(from) && DATE_RE.test(to)) {
        h = { span: { from, to } };
      }
    } else if (DATE_RE.test(hRaw)) {
      h = { day: hRaw };
    }
  }

  let s: string | null = sp.get("s")?.trim() || null;
  if (!h) s = null;

  return { p, h, s, mock };
}

export function serializeHistoryRange(h: HistoryRangeParam): string {
  if (typeof h === "string") return h;
  if ("day" in h) return h.day;
  return `${h.span.from}~${h.span.to}`;
}

export function serializeUrlState(state: AppUrlState): string {
  const sp = new URLSearchParams();
  if (state.mock) sp.set("mock", "1");
  if (state.p) sp.set("p", state.p);
  if (state.h) {
    sp.set("h", serializeHistoryRange(state.h));
    if (state.s) sp.set("s", state.s);
  }
  return sp.toString();
}

export function validateAppUrlState(
  state: AppUrlState,
  personDirectory?: readonly PersonDirectoryEntry[],
): AppUrlState {
  const { h, mock } = state;
  let { p, s } = state;

  if (p && personDirectory && personDirectory.length > 0) {
    const resolved = resolvePersonParam(p, personDirectory);
    if (!resolved) {
      return { ...EMPTY_URL_STATE, mock };
    }
    p = resolved;
  }

  if (!p) {
    return { p: null, h: null, s: null, mock };
  }

  if (!h) {
    s = null;
  }

  return { p, h, s, mock };
}

export function mergeUrlState(
  prev: AppUrlState,
  patch: Partial<AppUrlState>,
): AppUrlState {
  const next: AppUrlState = {
    p: patch.p !== undefined ? patch.p : prev.p,
    h: patch.h !== undefined ? patch.h : prev.h,
    s: patch.s !== undefined ? patch.s : prev.s,
    mock: patch.mock !== undefined ? patch.mock : prev.mock,
  };
  if (!next.p) {
    next.h = null;
    next.s = null;
  }
  if (!next.h) {
    next.s = null;
  }
  return next;
}