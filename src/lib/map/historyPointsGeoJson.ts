import { format } from "date-fns";
import type { TrackPoint } from "@/lib/track/filter";

export function trackPointsGeoJson(
  segments: TrackPoint[][],
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const seg of segments) {
    for (const p of seg) {
      features.push({
        type: "Feature",
        properties: {
          tst: p.tst,
          acc: p.acc ?? null,
          addr: p.addr ?? "",
          timeLabel: format(new Date(p.tst * 1000), "h:mm a"),
        },
        geometry: {
          type: "Point",
          coordinates: [p.lon, p.lat],
        },
      });
    }
  }
  return { type: "FeatureCollection", features };
}

export function segmentsFingerprint(segments: TrackPoint[][]): string {
  const flat = segments.flat();
  if (flat.length === 0) return "";
  return `${flat.length}:${flat[0]!.tst}:${flat[flat.length - 1]!.tst}`;
}