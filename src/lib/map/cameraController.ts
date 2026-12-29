import type { TrackAnalysis } from "@/types/contracts";

export type MapSelectionKind = "stop" | "trip" | "gap" | null;

export type MapSelection = {
  kind: MapSelectionKind;
  id: string | null;
};

export type SelectionSource = "sidebar" | "map" | "search" | "url" | "clear";

export type SelectionIntent = {
  id: string | null;
  source: SelectionSource;
  seq: number;
};

export type CameraAction =
  | { type: "none" }
  | { type: "fitHistory" }
  | { type: "focusStop"; stopId: string }
  | { type: "fitTrip"; tripId: string }
  | { type: "fitGap"; gapId: string }
  | { type: "panIfOffscreen"; kind: "stop" | "trip" | "gap"; id: string };

export type CameraControllerState = {
  /** Whether the user has manually zoomed, panned, or rotated since the last explicit camera intent. */
  userInteracted: boolean;
  /** The last `historyFitKey` (person + date range) whose initial fit ran. */
  lastFittedRangeKey: string | null;
  /** The last selection intent key (`${historyFitKey}::${seq}::${id}`) that triggered a camera move. */
  lastHandledSelectionKey: string | null;
};

export function createCameraControllerState(): CameraControllerState {
  return {
    userInteracted: false,
    lastFittedRangeKey: null,
    lastHandledSelectionKey: null,
  };
}

/** Derive the single normalized selection object from analysis + selectedId. */
export function resolveSelection(
  analysis: Pick<TrackAnalysis, "stops" | "trips" | "gaps"> | null | undefined,
  selectedId: string | null | undefined,
): MapSelection {
  if (!analysis || !selectedId) return { kind: null, id: null };
  if (analysis.stops.some((s) => s.id === selectedId)) {
    return { kind: "stop", id: selectedId };
  }
  if (analysis.trips.some((t) => t.id === selectedId)) {
    return { kind: "trip", id: selectedId };
  }
  if (analysis.gaps.some((g) => g.id === selectedId)) {
    return { kind: "gap", id: selectedId };
  }
  return { kind: null, id: null };
}

export function markUserCameraInteraction(
  state: CameraControllerState,
): CameraControllerState {
  if (state.userInteracted) return state;
  return { ...state, userInteracted: true };
}

export function requestExplicitFitAll(
  state: CameraControllerState,
  historyFitKey: string | null,
): { nextState: CameraControllerState; action: CameraAction } {
  return {
    nextState: {
      ...state,
      userInteracted: false,
      lastFittedRangeKey: historyFitKey ?? state.lastFittedRangeKey,
    },
    action: { type: "fitHistory" },
  };
}

export type DecideCameraInput = {
  mapReady: boolean;
  historyMode: boolean;
  historyFitKey: string | null;
  selection: MapSelection;
  intent: SelectionIntent;
};

/**
 * Single Google Maps-style camera decision function.
 *
 * Rules:
 * 1. Never move the camera on data refresh, live poll, re-render, hover,
 *    place-name resolve, or sheet resize when neither the range nor the
 *    selection intent changed.
 * 2. Never re-fit after the user has manually zoomed or panned until they
 *    pick a new selection, change range/person, or press Fit all / Recenter.
 * 3. Clearing a selection (empty map click or toggling the same item off)
 *    never moves the camera.
 * 4. Map clicks on stops/trips/gaps never change zoom — they only pan if the
 *    item is outside the visible padded viewport.
 * 5. Sidebar / search / initial URL selections frame the item once.
 */
export function decideCameraAction(
  state: CameraControllerState,
  input: DecideCameraInput,
): { nextState: CameraControllerState; action: CameraAction } {
  const { mapReady, historyMode, historyFitKey, selection, intent } = input;
  if (!mapReady || !historyMode || !historyFitKey) {
    return { nextState: state, action: { type: "none" } };
  }

  const rangeChanged = state.lastFittedRangeKey !== historyFitKey;
  const hasSelection = selection.kind != null && selection.id != null;
  const selectionKey = hasSelection
    ? `${historyFitKey}::${intent.seq}::${selection.id}`
    : null;
  const isNewSelection =
    selectionKey != null && selectionKey !== state.lastHandledSelectionKey;

  // 1. New selection takes precedence over initial range fit (avoids double fitBounds on deep-links).
  if (isNewSelection && selection.kind && selection.id) {
    const nextState: CameraControllerState = {
      userInteracted: false,
      lastFittedRangeKey: historyFitKey,
      lastHandledSelectionKey: selectionKey,
    };

    if (intent.source === "map") {
      return {
        nextState,
        action: {
          type: "panIfOffscreen",
          kind: selection.kind,
          id: selection.id,
        },
      };
    }

    if (selection.kind === "trip") {
      return { nextState, action: { type: "fitTrip", tripId: selection.id } };
    }
    if (selection.kind === "stop") {
      return { nextState, action: { type: "focusStop", stopId: selection.id } };
    }
    return { nextState, action: { type: "fitGap", gapId: selection.id } };
  }

  // 2. Range or person changed with no active selection -> fit the new range once.
  if (rangeChanged) {
    return {
      nextState: {
        userInteracted: false,
        lastFittedRangeKey: historyFitKey,
        lastHandledSelectionKey: state.lastHandledSelectionKey,
      },
      action: { type: "fitHistory" },
    };
  }

  // 3. Clearing selection, data refresh, re-render, hover, sheet resize, or post-manual-zoom -> never move.
  return { nextState: state, action: { type: "none" } };
}

export type ViewportRect = { width: number; height: number };
export type ViewportPadding = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

/**
 * True when a projected canvas pixel (x, y) is comfortably inside the visible
 * map area after subtracting HUD/sidebar/sheet padding.
 */
export function isPointInVisibleViewport(
  point: { x: number; y: number },
  viewport: ViewportRect,
  padding: ViewportPadding,
  marginPx = 36,
): boolean {
  const minX = padding.left + marginPx;
  const maxX = viewport.width - padding.right - marginPx;
  const minY = padding.top + marginPx;
  const maxY = viewport.height - padding.bottom - marginPx;
  if (minX >= maxX || minY >= maxY) return true;
  return point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY;
}
