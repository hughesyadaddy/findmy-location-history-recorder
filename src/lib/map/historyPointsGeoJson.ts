import type { HistorySelection } from "@/lib/history/timelineSelection";
import {
  isPointInSelection,
  selectionForPointTst,
  selectionMetaForLeg,
} from "@/lib/history/timelineSelection";
import type { TrackPoint } from "@/lib/track/filter";
import type { TrackLeg } from "@/lib/track/gaps";
import type { TimelineItem } from "@/lib/track/segment";
import { formatTstClock } from "@/lib/time";

export function trackPointsGeoJson(
  points: TrackPoint[],
  timeline: TimelineItem[],
  selection: HistorySelection | null,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = points.map((p) => {
    const row = selectionForPointTst(p.tst, timeline);
    const selected = isPointInSelection(p.tst, selection, timeline);
    return {
      type: "Feature",
      properties: {
        tst: p.tst,
        acc: p.acc ?? null,
        addr: p.addr ?? "",
        timeLabel: formatTstClock(p.tst),
        selectionKind: row?.kind ?? "",
        selectionId: row?.id ?? "",
        selected: selected ? 1 : 0,
      },
      geometry: {
        type: "Point",
        coordinates: [p.lon, p.lat],
      },
    };
  });
  return { type: "FeatureCollection", features };
}

export function trackLegsGeoJson(
  legs: TrackLeg[],
  kind: TrackLeg["kind"],
  timeline: TimelineItem[],
  selection: HistorySelection | null,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = legs
    .filter((leg) => leg.kind === kind)
    .map((leg, i) => {
      const meta = selectionMetaForLeg(leg, timeline);
      const selected =
        selection !== null &&
        meta !== null &&
        meta.kind === selection.kind &&
        meta.id === selection.id;
      return {
        type: "Feature",
        properties: {
          i,
          selectionKind: meta?.kind ?? "",
          selectionId: meta?.id ?? "",
          selected: selected ? 1 : 0,
        },
        geometry: {
          type: "LineString",
          coordinates: leg.points.map((p) => [p.lon, p.lat]),
        },
      };
    });
  return { type: "FeatureCollection", features };
}

export function trackFingerprint(points: TrackPoint[]): string {
  if (points.length === 0) return "";
  return `${points.length}:${points[0]!.tst}:${points[points.length - 1]!.tst}`;
}

/** @deprecated use trackFingerprint */
export function segmentsFingerprint(segments: TrackPoint[][]): string {
  return trackFingerprint(segments.flat());
}