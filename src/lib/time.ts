import { format, isValid } from "date-fns";

/** OwnTracks Recorder uses Unix seconds; guard ms mistakes. */
export function normalizeTst(tst: number): number {
  if (!Number.isFinite(tst)) return 0;
  if (tst > 1e12) return Math.floor(tst / 1000);
  return tst;
}

/** Clock time for a Unix tst; never throws. */
export function formatTstClock(tst: number): string {
  if (!Number.isFinite(tst)) return "—";
  const sec = normalizeTst(tst);
  if (sec <= 0) return "—";
  const d = new Date(sec * 1000);
  if (!isValid(d)) return "—";
  try {
    return format(d, "h:mm a");
  } catch {
    return "—";
  }
}

export function formatLastSeen(tst: number | undefined | null): string {
  if (tst === undefined || tst === null || !Number.isFinite(tst)) return "—";
  const sec = normalizeTst(tst);
  if (sec <= 0) return "—";
  const now = Math.floor(Date.now() / 1000);
  let diff = now - sec;
  if (diff < 0) diff = 0;

  if (diff < 45) return "just now";
  if (diff < 90) return "1 min ago";
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 7200) return "1 hr ago";
  if (diff < 86_400) return `${Math.round(diff / 3600)} hr ago`;
  if (diff < 172_800) return "yesterday";
  return `${Math.round(diff / 86_400)} days ago`;
}