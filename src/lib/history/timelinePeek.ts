import {
  formatDistanceMeters,
  formatDurationSeconds,
} from "@/lib/format";
import { formatTstClock } from "@/lib/time";
import type { TimelineItem } from "@/lib/track/segment";

/** Short label for mobile minimized sheet chrome when a timeline row is selected. */
export function timelineItemPeekTitle(item: TimelineItem): string {
  if (item.kind === "stop") {
    return `Stop · ${formatTstClock(item.arriveTst)} · ${item.placeLabel}`;
  }
  if (item.kind === "trip") {
    return `Trip · ${formatDistanceMeters(item.distanceM)} · ${formatDurationSeconds(item.endTst - item.startTst)}`;
  }
  return `No signal · ${formatTstClock(item.startTst)}`;
}