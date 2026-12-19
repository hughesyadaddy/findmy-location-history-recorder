import type { SheetSnap } from "@/types/contracts";

export const SHEET_SNAP_STORAGE_KEY = "fmt-sheet-snap-v1";

/** Visible chrome when bar snap: unified drag bar + peek row (px, excluding safe-area). */
export const BAR_CHROME_PX = 48;

export const SNAP_HALF_FRACTION = 0.49;
export const SNAP_FULL_FRACTION = 0.9;

const LEGACY_MINIMIZED = "minimized";

export function readStoredSnap(): SheetSnap | null {
  if (typeof window === "undefined") return null;
  const raw = sessionStorage.getItem(SHEET_SNAP_STORAGE_KEY);
  if (raw === "bar" || raw === "half" || raw === "full") return raw;
  if (raw === LEGACY_MINIMIZED) return "bar";
  return null;
}

export function storeSnap(snap: SheetSnap): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(SHEET_SNAP_STORAGE_KEY, snap);
}

export function barHeightPx(safeAreaBottomPx = 0): number {
  return BAR_CHROME_PX + Math.max(0, safeAreaBottomPx);
}

export function snapToHeightPx(
  snap: SheetSnap,
  viewportHeightPx: number,
  safeAreaBottomPx = 0,
): number {
  if (viewportHeightPx <= 0) return barHeightPx(safeAreaBottomPx);
  if (snap === "bar") {
    return Math.min(viewportHeightPx, barHeightPx(safeAreaBottomPx));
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
  const snaps: SheetSnap[] = ["bar", "half", "full"];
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

/** Tap handle toggles between bar and half (not full). */
export function toggleHandleTap(current: SheetSnap): SheetSnap {
  return current === "bar" ? "half" : "bar";
}

export function isSheetExpanded(snap: SheetSnap): boolean {
  return snap !== "bar";
}

/** `data-sheet-snap` value — includes legacy alias for script tests. */
export function sheetSnapDataAttr(snap: SheetSnap): string {
  return snap === "bar" ? LEGACY_MINIMIZED : snap;
}