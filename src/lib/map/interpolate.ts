export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothTowards(
  current: number,
  target: number,
  factor = 0.25,
): number {
  return lerp(current, target, factor);
}