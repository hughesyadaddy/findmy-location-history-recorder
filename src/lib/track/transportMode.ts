import type {
  GapSegment,
  RecorderLocation,
  TransportInference,
} from "@/types/contracts";
import { haversineMeters, pathLengthM } from "@/lib/geo/distance";

export interface KinematicContext {
  points: RecorderLocation[];
  gaps?: GapSegment[];
  insideNycPack: boolean;
}

function avgSpeedKmh(points: RecorderLocation[]): number {
  if (points.length < 2) return 0;
  const durationS = Math.max(1, points.at(-1)!.tst - points[0]!.tst);
  const distanceM = pathLengthM(points.map((p) => ({ lat: p.lat, lon: p.lon })));
  return distanceM / 1000 / (durationS / 3600);
}

function maxSpeedKmh(points: RecorderLocation[]): number {
  let max = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dt = Math.max(1, b.tst - a.tst);
    const d = haversineMeters(a.lat, a.lon, b.lat, b.lon);
    max = Math.max(max, (d / 1000) / (dt / 3600));
  }
  return max;
}

function longestGapS(gaps?: GapSegment[]): number {
  if (!gaps?.length) return 0;
  return Math.max(...gaps.map((g) => g.durationS));
}

function subwaySignature(
  points: RecorderLocation[],
  gaps: GapSegment[] | undefined,
  insideNycPack: boolean,
): boolean {
  if (insideNycPack) return false;
  const gapS = longestGapS(gaps);
  const avg = avgSpeedKmh(points);
  const distanceM = pathLengthM(points.map((p) => ({ lat: p.lat, lon: p.lon })));
  if (gapS < 240) return false;
  if (distanceM < 1500 || distanceM > 80_000) return false;
  if (avg < 12 || avg > 55) return false;
  return true;
}

/**
 * Kinematic fallback when geo-local matchers do not apply.
 */
export function inferTransportMode(
  ctx: KinematicContext,
): TransportInference {
  const { points, gaps, insideNycPack } = ctx;
  if (points.length < 2) {
    return { mode: "unknown", confidence: "low", source: "kinematic" };
  }

  const avg = avgSpeedKmh(points);
  const max = maxSpeedKmh(points);
  const distanceM = pathLengthM(points.map((p) => ({ lat: p.lat, lon: p.lon })));

  if (subwaySignature(points, gaps, insideNycPack)) {
    return {
      mode: "transit",
      confidence: "low",
      source: "kinematic",
    };
  }

  if (avg < 2.5 && distanceM < 3000) {
    return { mode: "walk", confidence: "medium", source: "kinematic" };
  }
  if (avg < 4.5 && max < 12 && distanceM < 8000) {
    return { mode: "walk", confidence: "low", source: "kinematic" };
  }
  if (avg >= 12 && max > 50 && distanceM > 5000) {
    return { mode: "plane", confidence: "low", source: "kinematic" };
  }
  if (avg >= 55 || (max > 90 && distanceM > 8000)) {
    return {
      mode: "car",
      confidence: avg >= 45 ? "medium" : "low",
      source: "kinematic",
    };
  }
  if (avg >= 4 && avg <= 35 && max < 38 && distanceM > 400) {
    return { mode: "bike", confidence: "low", source: "kinematic" };
  }
  if (avg >= 8 && avg <= 45 && distanceM > 800) {
    return { mode: "transit", confidence: "low", source: "kinematic" };
  }

  return { mode: "unknown", confidence: "low", source: "kinematic" };
}