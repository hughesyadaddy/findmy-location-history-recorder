export type KeyboardNavDirection = "up" | "down";

/** Wrap-around next index for arrow-key list navigation. */
export function nextKeyboardIndex(
  current: number,
  direction: KeyboardNavDirection,
  length: number,
): number {
  if (length <= 0) return -1;
  const clamped = current < 0 ? 0 : current;
  if (direction === "down") {
    return (clamped + 1) % length;
  }
  return (clamped - 1 + length) % length;
}

/** Reset highlight when the filter query changes. */
export function activeIndexAfterQueryChange(length: number): number {
  return length > 0 ? 0 : -1;
}