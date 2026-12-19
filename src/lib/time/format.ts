const MINUTE_S = 60;
const HOUR_S = 60 * MINUTE_S;
const DAY_S = 24 * HOUR_S;

const FT_PER_M = 3.28084;
const MI_PER_M = 1 / 1609.344;

/**
 * Relative last-seen label, e.g. `2m ago`, `3h ago`, `Yesterday`.
 */
export function formatRelativeLastSeen(
  tst: number,
  now: Date = new Date(),
): string {
  const nowTst = Math.floor(now.getTime() / 1000);
  const delta = Math.max(0, nowTst - tst);

  if (delta < MINUTE_S) return "Just now";
  if (delta < HOUR_S) {
    const m = Math.floor(delta / MINUTE_S);
    return `${m}m ago`;
  }
  if (delta < DAY_S) {
    const h = Math.floor(delta / HOUR_S);
    return `${h}h ago`;
  }
  if (delta < 2 * DAY_S) return "Yesterday";

  const d = Math.floor(delta / DAY_S);
  if (d < 7) return `${d}d ago`;

  return new Date(tst * 1000).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

/** Dwell duration, e.g. `1h 24m` or `45m`. */
export function formatDwellDuration(durationS: number): string {
  const total = Math.max(0, Math.round(durationS));
  if (total < MINUTE_S) return "<1m";

  const hours = Math.floor(total / HOUR_S);
  const minutes = Math.floor((total % HOUR_S) / MINUTE_S);

  if (hours <= 0) return `${minutes}m`;
  if (minutes <= 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/** Local clock range for a stop, e.g. `2:15 PM – 4:40 PM`. */
export function formatLocalTimeRange(startTst: number, endTst: number): string {
  const fmt = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  const start = fmt.format(new Date(startTst * 1000));
  const end = fmt.format(new Date(endTst * 1000));
  return `${start} – ${end}`;
}

/** Imperial distance for nautical UI: `1.4 mi` or `320 ft`. */
export function formatDistanceImperial(distanceM: number): string {
  const m = Math.max(0, distanceM);
  const mi = m * MI_PER_M;
  if (mi >= 0.1) {
    const rounded = mi >= 10 ? Math.round(mi) : Math.round(mi * 10) / 10;
    return `${rounded} mi`;
  }
  const ft = Math.round(m * FT_PER_M);
  return `${ft} ft`;
}

/** Hotspot frequency label, e.g. `Visited 14 days in 30d`. */
export function formatHotspotVisitLabel(visitCount: number): string {
  const days = Math.max(0, Math.round(visitCount));
  const noun = days === 1 ? "day" : "days";
  return `Visited ${days} ${noun} in 30d`;
}