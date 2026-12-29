import { formatDwellDuration } from "@/lib/time/format";
import type { TransportInference, TransportMode } from "@/types/contracts";

const PILL_TZ = "America/New_York";

function nyDateParts(tst: number): { month: string; day: number; key: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: PILL_TZ,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).formatToParts(new Date(tst * 1000));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    month: get("month"),
    day: Number(get("day")),
    key: `${get("year")}-${get("month")}-${get("day")}`,
  };
}

/**
 * Compact date for map pills, in New York time:
 * `Dec 25`, or `Dec 24–25` / `Dec 31–Jan 1` when the stay or trip crosses midnight.
 */
export function formatPillDate(startTst: number, endTst: number = startTst): string {
  if (!Number.isFinite(startTst)) return "";
  const a = nyDateParts(startTst);
  const b = nyDateParts(Number.isFinite(endTst) ? Math.max(startTst, endTst) : startTst);
  if (a.key === b.key) return `${a.month} ${a.day}`;
  if (a.month === b.month) return `${a.month} ${a.day}–${b.day}`;
  return `${a.month} ${a.day}–${b.month} ${b.day}`;
}

/** In ems. Large enough that MapLibre keeps only the explicit line breaks. */
export const MAP_PILL_MAX_WIDTH = 1000;

/** Maximum place-name length on the map, including the ellipsis when truncated. */
export const MAX_PILL_PLACE_NAME = 28;
const MAX_PILL_PLACE_WIDTH = 20;

function splitGraphemes(text: string): string[] {
  if (typeof Intl.Segmenter === "function") {
    return Array.from(
      new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text),
      (part) => part.segment,
    );
  }
  return Array.from(text);
}

function approxGlyphWidth(g: string): number {
  if (/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g)) return 1.3;
  const cp = g.codePointAt(0) ?? 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xff01 && cp <= 0xff60)
  ) return 1;
  if (/^[WM@%]$/.test(g)) return 1;
  if (/^[mw]$/.test(g)) return 0.9;
  if (/^[A-Z]$/.test(g)) return 0.75;
  if (/^[ilI.,'!|:; ]$/.test(g)) return 0.32;
  return 0.6;
}

/** Keep a place name on one line, truncating long names without splitting emoji. */
export function truncatePillPlaceName(placeName: string): string {
  const place = placeName.replace(/\s+/g, " ").trim();
  const chars = splitGraphemes(place);
  const widths = chars.map(approxGlyphWidth);
  const total = widths.reduce((sum, w) => sum + w, 0);
  if (chars.length <= MAX_PILL_PLACE_NAME && total <= MAX_PILL_PLACE_WIDTH) {
    return place;
  }
  let width = 1; // reserve room for the ellipsis
  let count = 0;
  while (
    count < chars.length &&
    count < MAX_PILL_PLACE_NAME - 1 &&
    width + widths[count]! <= MAX_PILL_PLACE_WIDTH
  ) {
    width += widths[count]!;
    count++;
  }
  return chars.slice(0, count).join("").trimEnd() + "…";
}

/** On-map stop pill: place and duration on line 1, date on line 2. */
export function formatStopPillLabel(
  placeName: string,
  dwellS: number,
  arriveTst?: number,
  leaveTst?: number,
): string {
  const place = truncatePillPlaceName(placeName) || "Stop";
  const base = `${place} · ${formatDwellDuration(dwellS)}`;
  if (arriveTst == null) return base;
  const date = formatPillDate(arriveTst, leaveTst ?? arriveTst);
  return date ? `${base}\n${date}` : base;
}

/** Gap badge along dashed gap line. */
export function formatGapPillLabel(durationS: number): string {
  return `Find My off · ${formatDwellDuration(durationS)}`;
}

const MIN_TRIP_OPACITY = 0.22;
const MAX_FADE_OPACITY = 0.38;
const RECENT_OPACITY = 0.95;
const DIMMED_WITH_SELECTION_OPACITY = 0.12;
const DIMMED_WITH_SELECTION_WIDTH = 1.8;
const SELECTED_TRIP_WIDTH = 5;

const TRIP_MODE_LINE_COLORS: Record<TransportMode, string> = {
  walk: "#10B981",
  bike: "#84CC16",
  car: "#3B82F6",
  subway: "#A855F7",
  train: "#6366F1",
  plane: "#38BDF8",
  transit: "#14B8A6",
};

/** Vivid stroke for a selected trip from inferred transport mode. */
export function tripModeLineColor(
  transport: TransportInference | undefined,
  fallbackRoute: string,
): string {
  const mode = transport?.mode;
  if (!mode) return fallbackRoute;
  if (mode === "subway") {
    const leg = transport?.transit?.legs?.[0];
    if (leg?.colorHex) return leg.colorHex;
  }
  return TRIP_MODE_LINE_COLORS[mode] ?? fallbackRoute;
}

export type TripRecencyStyle = {
  lineOpacity: number;
  lineWidth: number;
};

/**
 * Fade older trips when many days overlap; keep newest / selected crisp.
 * `recencyRank` 0 = most recent trip by end time.
 */
export function tripRecencyStyle(
  recencyRank: number,
  tripCount: number,
  selected: boolean,
  hasSelection = false,
): TripRecencyStyle {
  if (selected) {
    return { lineOpacity: RECENT_OPACITY, lineWidth: SELECTED_TRIP_WIDTH };
  }
  if (hasSelection) {
    return {
      lineOpacity: DIMMED_WITH_SELECTION_OPACITY,
      lineWidth: DIMMED_WITH_SELECTION_WIDTH,
    };
  }
  if (tripCount <= 1) {
    return { lineOpacity: 0.92, lineWidth: 3.25 };
  }
  if (recencyRank === 0) {
    return { lineOpacity: RECENT_OPACITY, lineWidth: 3.35 };
  }
  const oldestRank = tripCount - 1;
  const t = recencyRank / Math.max(1, oldestRank);
  const lineOpacity = MAX_FADE_OPACITY - t * (MAX_FADE_OPACITY - MIN_TRIP_OPACITY);
  const lineWidth = 3.1 - t * 1.1;
  return { lineOpacity, lineWidth };
}

/** Heatmap weight from dwell seconds (compact stops, stronger for 8h+). */
export function dwellHeatWeight(dwellS: number): number {
  const minutes = Math.max(1, dwellS / 60);
  const eightHours = 8 * 60;
  const t = Math.min(1, Math.log1p(minutes) / Math.log1p(eightHours));
  return 0.14 + t * 0.86;
}

/** Sort key for label collision (longer dwell + selection wins). */
export function stopLabelPriority(
  dwellS: number,
  selected: boolean,
  hovered: boolean,
): number {
  let score = dwellS;
  if (selected) score += 1_000_000_000;
  if (hovered) score += 500_000_000;
  return score;
}