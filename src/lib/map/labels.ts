import { formatDwellDuration } from "@/lib/time/format";

/** On-map stop pill: `Home · 11h 40m` */
export function formatStopPillLabel(
  placeName: string,
  dwellS: number,
): string {
  const place = placeName.trim() || "Stop";
  return `${place} · ${formatDwellDuration(dwellS)}`;
}

/** Gap badge along dashed gap line. */
export function formatGapPillLabel(durationS: number): string {
  return `Find My off · ${formatDwellDuration(durationS)}`;
}

const MIN_TRIP_OPACITY = 0.22;
const MAX_FADE_OPACITY = 0.38;
const RECENT_OPACITY = 0.95;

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
): TripRecencyStyle {
  if (selected) {
    return { lineOpacity: RECENT_OPACITY, lineWidth: 4.5 };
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