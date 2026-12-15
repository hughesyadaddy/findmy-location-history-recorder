import { formatDuration, intervalToDuration } from "date-fns";
import { formatLastSeen } from "@/lib/time";

export function formatRelativeTime(tst: number | undefined | null): string {
  return formatLastSeen(tst);
}

export { normalizeTst, formatLastSeen, formatTstClock } from "@/lib/time";

export function formatDurationSeconds(seconds: number): string {
  const duration = intervalToDuration({ start: 0, end: seconds * 1000 });
  return formatDuration(duration, { format: ["hours", "minutes"] }) || "0m";
}

export function formatDistanceMeters(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

export function faceDataUrl(face?: string): string | undefined {
  if (!face) return undefined;
  if (face.startsWith("data:")) return face;
  return `data:image/jpeg;base64,${face}`;
}