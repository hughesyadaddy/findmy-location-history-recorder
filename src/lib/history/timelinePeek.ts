import type { ResolvedStopPlace } from "@/lib/api/places";
import {
  formatDistanceMeters,
  formatDurationSeconds,
} from "@/lib/format";
import { formatStopPeekTitle } from "@/lib/history/stopPlaceDisplay";
import { formatTstClock } from "@/lib/time";
import type { TimelineItem } from "@/lib/track/segment";

/** Short label for mobile minimized sheet chrome when a timeline row is selected. */
export function timelineItemPeekTitle(
  item: TimelineItem,
  resolvedStopPlace?: ResolvedStopPlace | null,
): string {
  if (item.kind === "stop") {
    const where = formatStopPeekTitle(resolvedStopPlace, item.placeLabel);
    return `Stop · ${formatTstClock(item.arriveTst)} · ${where}`;
  }
  if (item.kind === "trip") {
    return `Trip · ${formatDistanceMeters(item.distanceM)} · ${formatDurationSeconds(item.endTst - item.startTst)}`;
  }
  return `No signal · ${formatTstClock(item.startTst)}`;
}