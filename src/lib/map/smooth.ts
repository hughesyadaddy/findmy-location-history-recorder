export type LngLat = [number, number];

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

/** Gentle arc for two-point segments (gaps or very short trips). */
function smoothTwoPoint(
  a: LngLat,
  b: LngLat,
  segments: number,
): LngLat[] {
  const mid: LngLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const bend = Math.min(0.15, len * 0.08);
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

/**
 * Smooth polyline through anchors using Catmull–Rom / cubic interpolation.
 * Passes through every input vertex without sharp zig-zags.
 */
export function smoothLineCoordinates(
  points: LngLat[],
  segmentsPerSpan = 8,
): LngLat[] {
  if (points.length <= 1) return [...points];
  if (points.length === 2) {
    return smoothTwoPoint(points[0]!, points[1]!, segmentsPerSpan);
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