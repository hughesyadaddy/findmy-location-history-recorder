export type LngLat = [number, number];

export type SmoothLineOptions = {
  /** Fan overlapping trips that share the same chord (0 = first trip). */
  fanIndex?: number;
};

/** Catmull–Rom sample between p1 and p2 with phantom endpoints p0, p3. */
function catmullRom(
  p0: LngLat,
  p1: LngLat,
  p2: LngLat,
  p3: LngLat,
  t: number,
): LngLat {
  const t2 = t * t;
  const t3 = t2 * t;
  const lon =
    0.5 *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const lat =
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return [lon, lat];
}

function dedupeConsecutive(coords: LngLat[]): LngLat[] {
  if (coords.length === 0) return coords;
  const out: LngLat[] = [coords[0]!];
  for (let i = 1; i < coords.length; i++) {
    const prev = out[out.length - 1]!;
    const cur = coords[i]!;
    if (prev[0] !== cur[0] || prev[1] !== cur[1]) out.push(cur);
  }
  return out;
}

/** Lateral offset sign follows travel direction (A→B vs B→A bends opposite ways). */
function chordBendMagnitude(len: number): number {
  const fraction = Math.min(0.12, Math.max(0.08, 0.1));
  return Math.min(len * fraction, len * 0.12);
}

/**
 * Gentle quadratic Bezier arc for two-point (or collapsed) segments.
 * Curvature is perpendicular to the chord; reversed endpoints flip the bend side.
 */
export function smoothTwoPointArc(
  a: LngLat,
  b: LngLat,
  segments: number,
  options: SmoothLineOptions = {},
): LngLat[] {
  const mid: LngLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const fanIndex = options.fanIndex ?? 0;
  const fanSpread = fanIndex * len * 0.018;
  const bend = chordBendMagnitude(len) + fanSpread;
  const control: LngLat = [
    mid[0] - (dy / len) * bend,
    mid[1] + (dx / len) * bend,
  ];
  const out: LngLat[] = [a];
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    const u = 1 - t;
    out.push([
      u * u * a[0] + 2 * u * t * control[0] + t * t * b[0],
      u * u * a[1] + 2 * u * t * control[1] + t * t * b[1],
    ]);
  }
  out.push(b);
  return dedupeConsecutive(out);
}

/** True when intermediate vertices lie almost on the chord (sparse / collinear). */
export function coordinatesNearlyCollinear(points: LngLat[]): boolean {
  if (points.length <= 2) return true;
  const a = points[0]!;
  const b = points[points.length - 1]!;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return true;
  for (let i = 1; i < points.length - 1; i++) {
    const px = points[i]![0] - a[0];
    const py = points[i]![1] - a[1];
    const cross = Math.abs(px * dy - py * dx) / len;
    if (cross > 2e-5) return false;
  }
  return true;
}

/**
 * Smooth polyline through anchors using Catmull–Rom / cubic interpolation.
 * Passes through every input vertex without sharp zig-zags.
 */
export function smoothLineCoordinates(
  points: LngLat[],
  segmentsPerSpan = 8,
  options: SmoothLineOptions = {},
): LngLat[] {
  if (points.length <= 1) return [...points];
  if (points.length === 2 || coordinatesNearlyCollinear(points)) {
    return smoothTwoPointArc(
      points[0]!,
      points[points.length - 1]!,
      segmentsPerSpan,
      options,
    );
  }

  const out: LngLat[] = [];
  const extended: LngLat[] = [
    points[0]!,
    ...points,
    points[points.length - 1]!,
  ];

  for (let i = 1; i < extended.length - 2; i++) {
    const p0 = extended[i - 1]!;
    const p1 = extended[i]!;
    const p2 = extended[i + 1]!;
    const p3 = extended[i + 2]!;
    for (let s = 0; s < segmentsPerSpan; s++) {
      out.push(catmullRom(p0, p1, p2, p3, s / segmentsPerSpan));
    }
  }
  out.push(points[points.length - 1]!);
  return dedupeConsecutive(out);
}