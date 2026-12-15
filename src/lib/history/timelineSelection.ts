import type { TrackLeg } from "@/lib/track/gaps";
import type { TrackPoint } from "@/lib/track/filter";
import type { TimelineItem } from "@/lib/track/segment";

export type SelectableKind = "stop" | "trip" | "signalGap";

export type HistorySelection = {
  kind: SelectableKind;
  id: string;
};

export function selectionKey(sel: HistorySelection): string {
  return `${sel.kind}:${sel.id}`;
}

export function toggleSelection(
  current: HistorySelection | null,
  next: HistorySelection,
): HistorySelection | null {
  if (
    current &&
    current.kind === next.kind &&
    current.id === next.id
  ) {
    return null;
  }
  return next;
}

export function findTimelineItem(
  timeline: TimelineItem[],
  selection: HistorySelection,
): TimelineItem | undefined {
  return timeline.find((i) => i.id === selection.id && i.kind === selection.kind);
}

/** Primary timeline row for a history point (stop wins over trip). */
export function selectionForPointTst(
  tst: number,
  timeline: TimelineItem[],
): HistorySelection | null {
  for (const item of timeline) {
    if (
      item.kind === "stop" &&
      tst >= item.arriveTst &&
      tst <= item.leaveTst
    ) {
      return { kind: "stop", id: item.id };
    }
  }
  for (const item of timeline) {
    if (item.kind === "trip" && item.points.some((p) => p.tst === tst)) {
      return { kind: "trip", id: item.id };
    }
  }
  for (const item of timeline) {
    if (
      item.kind === "signalGap" &&
      (tst === item.startTst || tst === item.endTst)
    ) {
      return { kind: "signalGap", id: item.id };
    }
  }
  return null;
}

export function selectionMetaForLeg(
  leg: TrackLeg,
  timeline: TimelineItem[],
): HistorySelection | null {
  if (leg.points.length < 2) return null;

  if (leg.kind === "dashed") {
    const a = leg.points[0]!;
    const b = leg.points[1]!;
    for (const item of timeline) {
      if (
        item.kind === "signalGap" &&
        item.startTst === a.tst &&
        item.endTst === b.tst
      ) {
        return { kind: "signalGap", id: item.id };
      }
    }
    return null;
  }

  const first = leg.points[0]!.tst;
  const last = leg.points[leg.points.length - 1]!.tst;

  for (const item of timeline) {
    if (
      item.kind === "stop" &&
      first >= item.arriveTst &&
      last <= item.leaveTst
    ) {
      return { kind: "stop", id: item.id };
    }
  }

  for (const item of timeline) {
    if (item.kind !== "trip") continue;
    if (
      item.points[0]?.tst === first &&
      item.points[item.points.length - 1]?.tst === last
    ) {
      return { kind: "trip", id: item.id };
    }
    if (first >= item.startTst && last <= item.endTst) {
      return { kind: "trip", id: item.id };
    }
  }

  return null;
}

export function isPointInSelection(
  tst: number,
  selection: HistorySelection | null,
  timeline: TimelineItem[],
): boolean {
  if (!selection) return false;
  const item = findTimelineItem(timeline, selection);
  if (!item) return false;
  if (item.kind === "stop") {
    return tst >= item.arriveTst && tst <= item.leaveTst;
  }
  if (item.kind === "trip") {
    return item.points.some((p) => p.tst === tst);
  }
  return tst === item.startTst || tst === item.endTst;
}

export function mapTargetForSelection(
  selection: HistorySelection,
  timeline: TimelineItem[],
  trackPoints: TrackPoint[],
): { lon: number; lat: number; fitPoints: TrackPoint[] } | null {
  const item = findTimelineItem(timeline, selection);
  if (!item) return null;
  if (item.kind === "stop") {
    return { lon: item.lon, lat: item.lat, fitPoints: [] };
  }
  if (item.kind === "trip") {
    return {
      lon: item.points[0]?.lon ?? 0,
      lat: item.points[0]?.lat ?? 0,
      fitPoints: item.points,
    };
  }
  const from = trackPoints.find((p) => p.tst === item.startTst);
  const to = trackPoints.find((p) => p.tst === item.endTst);
  if (!from || !to) return null;
  return {
    lon: (from.lon + to.lon) / 2,
    lat: (from.lat + to.lat) / 2,
    fitPoints: [from, to],
  };
}