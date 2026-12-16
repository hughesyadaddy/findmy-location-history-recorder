export type SheetSnap = "minimized" | "half" | "full";

export const SHEET_SNAP_STORAGE_KEY = "fmt-sheet-snap-v1";

/** Visible chrome when minimized: handle + title row (px, excluding safe-area). */
export const MINIMIZED_CHROME_PX = 72;

export const SNAP_HALF_FRACTION = 0.46;
export const SNAP_FULL_FRACTION = 0.9;

export function readStoredSnap(): SheetSnap | null {
  if (typeof window === "undefined") return null;
  const raw = sessionStorage.getItem(SHEET_SNAP_STORAGE_KEY);
  if (raw === "minimized" || raw === "half" || raw === "full") return raw;
  return null;
}

export function storeSnap(snap: SheetSnap): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(SHEET_SNAP_STORAGE_KEY, snap);
}

export function minimizedHeightPx(safeAreaBottomPx = 0): number {
  return MINIMIZED_CHROME_PX + Math.max(0, safeAreaBottomPx);
}

export function snapToHeightPx(
  snap: SheetSnap,
  viewportHeightPx: number,
  safeAreaBottomPx = 0,
): number {
  if (viewportHeightPx <= 0) return minimizedHeightPx(safeAreaBottomPx);
  if (snap === "minimized") {
    return Math.min(viewportHeightPx, minimizedHeightPx(safeAreaBottomPx));
  }
  if (snap === "half") {
    return viewportHeightPx * SNAP_HALF_FRACTION;
  }
  return viewportHeightPx * SNAP_FULL_FRACTION;
}

export function nearestSnap(
  heightPx: number,
  viewportHeightPx: number,
  safeAreaBottomPx = 0,
): SheetSnap {
  const snaps: SheetSnap[] = ["minimized", "half", "full"];
  let best: SheetSnap = "half";
  let bestDist = Number.POSITIVE_INFINITY;
  for (const snap of snaps) {
    const target = snapToHeightPx(snap, viewportHeightPx, safeAreaBottomPx);
    const dist = Math.abs(target - heightPx);
    if (dist < bestDist) {
      bestDist = dist;
      best = snap;
    }
  }
  return best;
}

/** Tap handle toggles between minimized and half (not full). */
export function toggleHandleTap(current: SheetSnap): SheetSnap {
  return current === "minimized" ? "half" : "minimized";
}

export function isExpanded(snap: SheetSnap): boolean {
  return snap !== "minimized";
}