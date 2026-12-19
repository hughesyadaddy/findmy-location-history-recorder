import type { DateRangePreset, UrlState } from "@/types/contracts";

export const DEFAULT_URL_STATE: UrlState = {
  personId: null,
  range: "today",
  selectedId: null,
  mock: false,
};

const VALID_RANGES: ReadonlySet<DateRangePreset> = new Set([
  "today",
  "yesterday-today",
  "7d-today",
  "custom",
]);

function parseRangeFromLegacyH(h: string | null): DateRangePreset | null {
  if (!h) return null;
  switch (h) {
    case "today":
      return "today";
    case "yesterday":
      return "yesterday-today";
    case "7d":
      return "7d-today";
    default:
      return null;
  }
}

function parseRangeParam(
  r: string | null,
  h: string | null,
): DateRangePreset {
  if (r && VALID_RANGES.has(r as DateRangePreset)) {
    return r as DateRangePreset;
  }
  const legacy = parseRangeFromLegacyH(h);
  if (legacy) return legacy;
  return "today";
}

/**
 * Parse `URLSearchParams` (or location search string) into canonical {@link UrlState}.
 */
export function parseUrlState(
  input: URLSearchParams | string,
): UrlState {
  const params =
    typeof input === "string" ? new URLSearchParams(input) : input;

  const personId = params.get("p")?.trim() || null;
  const range = parseRangeParam(params.get("r"), params.get("h"));
  const from = params.get("from")?.trim() || undefined;
  const to = params.get("to")?.trim() || undefined;
  const mock = params.get("mock") === "1";

  let selectedId = params.get("s")?.trim() || null;
  if (!personId) {
    selectedId = null;
  }

  const state: UrlState = {
    personId,
    range,
    selectedId,
    mock,
  };

  if (range === "custom") {
    if (from) state.from = from;
    if (to) state.to = to;
  }

  return state;
}

/**
 * Serialize {@link UrlState} to query params (`p`, `r`, `from`, `to`, `s`, `mock`).
 */
export function serializeUrlState(state: UrlState): URLSearchParams {
  const params = new URLSearchParams();

  if (state.mock) {
    params.set("mock", "1");
  }

  if (state.personId) {
    params.set("p", state.personId);

    if (state.range !== "today") {
      params.set("r", state.range);
    }

    if (state.range === "custom") {
      if (state.from) params.set("from", state.from);
      if (state.to) params.set("to", state.to);
    }

    if (state.selectedId) {
      params.set("s", state.selectedId);
    }
  }

  return params;
}

export function urlStateToSearchString(state: UrlState): string {
  const q = serializeUrlState(state).toString();
  return q ? `?${q}` : "";
}

export function parseUrlStateFromHref(href: string): UrlState {
  try {
    const url = new URL(href, "http://local.invalid");
    return parseUrlState(url.searchParams);
  } catch {
    return { ...DEFAULT_URL_STATE };
  }
}