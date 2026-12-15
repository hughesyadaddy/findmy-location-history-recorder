import type { TrackPoint } from "@/lib/track/filter";
import type { TrackLeg } from "@/lib/track/gaps";
import { formatTstClock } from "@/lib/time";

export function trackPointsGeoJson(
  points: TrackPoint[],
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = points.map((p) => ({
    type: "Feature",
    properties: {
      tst: p.tst,
      acc: p.acc ?? null,
      addr: p.addr ?? "",
      timeLabel: formatTstClock(p.tst),
    },
    geometry: {
      type: "Point",
      coordinates: [p.lon, p.lat],
    },
  }));
  return { type: "FeatureCollection", features };
}

export function trackLegsGeoJson(
  legs: TrackLeg[],
  kind: TrackLeg["kind"],
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = legs
    .filter((leg) => leg.kind === kind)
    .map((leg, i) => ({
      type: "Feature",
      properties: { i },
      geometry: {
        type: "LineString",
        coordinates: leg.points.map((p) => [p.lon, p.lat]),
      },
    }));
  return { type: "FeatureCollection", features };
}

export function trackFingerprint(
  points: TrackPoint[],
): string {
  if (points.length === 0) return "";
  return `${points.length}:${points[0]!.tst}:${points[points.length - 1]!.tst}`;
}

/** @deprecated use trackFingerprint */
export function segmentsFingerprint(segments: TrackPoint[][]): string {
  return trackFingerprint(segments.flat());
}