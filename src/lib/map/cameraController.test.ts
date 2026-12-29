import { describe, expect, it } from "vitest";
import {
  createCameraControllerState,
  decideCameraAction,
  isPointInVisibleViewport,
  markUserCameraInteraction,
  requestExplicitFitAll,
  resolveSelection,
} from "./cameraController";

const sampleAnalysis = {
  stops: [{ id: "stop-1" }, { id: "stop-2" }] as never[],
  trips: [{ id: "trip-1" }] as never[],
  gaps: [{ id: "gap-1" }] as never[],
};

describe("resolveSelection", () => {
  it("resolves stop, trip, gap, and null cleanly", () => {
    expect(resolveSelection(sampleAnalysis, "stop-1")).toEqual({ kind: "stop", id: "stop-1" });
    expect(resolveSelection(sampleAnalysis, "trip-1")).toEqual({ kind: "trip", id: "trip-1" });
    expect(resolveSelection(sampleAnalysis, "gap-1")).toEqual({ kind: "gap", id: "gap-1" });
    expect(resolveSelection(sampleAnalysis, "missing")).toEqual({ kind: null, id: null });
    expect(resolveSelection(sampleAnalysis, null)).toEqual({ kind: null, id: null });
  });
});

describe("decideCameraAction (Google Maps camera rules)", () => {
  it("fits history once on initial range load and does not move on data refresh", () => {
    const s0 = createCameraControllerState();
    const r1 = decideCameraAction(s0, {
      mapReady: true,
      historyMode: true,
      historyFitKey: "hernan|custom|2026-12-26|2026-12-27",
      selection: { kind: null, id: null },
      intent: { id: null, source: "url", seq: 0 },
    });
    expect(r1.action).toEqual({ type: "fitHistory" });

    // Simulated data refresh / live poll / server enrichment / place-name update:
    const r2 = decideCameraAction(r1.nextState, {
      mapReady: true,
      historyMode: true,
      historyFitKey: "hernan|custom|2026-12-26|2026-12-27",
      selection: { kind: null, id: null },
      intent: { id: null, source: "url", seq: 0 },
    });
    expect(r2.action).toEqual({ type: "none" });
  });

  it("never re-fits after a manual zoom or pan, even when a stop or trip is selected and data refreshes", () => {
    let state = createCameraControllerState();
    // 1. User selects a trip from sidebar -> fits once
    const r1 = decideCameraAction(state, {
      mapReady: true,
      historyMode: true,
      historyFitKey: "hernan|24h",
      selection: { kind: "trip", id: "trip-1" },
      intent: { id: "trip-1", source: "sidebar", seq: 1 },
    });
    expect(r1.action).toEqual({ type: "fitTrip", tripId: "trip-1" });
    state = r1.nextState;

    // 2. User manually zooms out and pans
    state = markUserCameraInteraction(state);
    expect(state.userInteracted).toBe(true);

    // 3. Live poll / analysis re-render / sheet resize happens with same selection -> NO camera move
    const r2 = decideCameraAction(state, {
      mapReady: true,
      historyMode: true,
      historyFitKey: "hernan|24h",
      selection: { kind: "trip", id: "trip-1" },
      intent: { id: "trip-1", source: "sidebar", seq: 1 },
    });
    expect(r2.action).toEqual({ type: "none" });
    expect(r2.nextState.userInteracted).toBe(true);
  });

  it("never changes zoom on a map click (returns panIfOffscreen)", () => {
    let state = createCameraControllerState();
    state = decideCameraAction(state, {
      mapReady: true,
      historyMode: true,
      historyFitKey: "hernan|24h",
      selection: { kind: null, id: null },
      intent: { id: null, source: "url", seq: 0 },
    }).nextState;
    state = markUserCameraInteraction(state);

    const rStop = decideCameraAction(state, {
      mapReady: true,
      historyMode: true,
      historyFitKey: "hernan|24h",
      selection: { kind: "stop", id: "stop-1" },
      intent: { id: "stop-1", source: "map", seq: 2 },
    });
    expect(rStop.action).toEqual({ type: "panIfOffscreen", kind: "stop", id: "stop-1" });

    const rTrip = decideCameraAction(rStop.nextState, {
      mapReady: true,
      historyMode: true,
      historyFitKey: "hernan|24h",
      selection: { kind: "trip", id: "trip-1" },
      intent: { id: "trip-1", source: "map", seq: 3 },
    });
    expect(rTrip.action).toEqual({ type: "panIfOffscreen", kind: "trip", id: "trip-1" });
  });

  it("does not move camera when clearing a selection", () => {
    let state = createCameraControllerState();
    state = decideCameraAction(state, {
      mapReady: true,
      historyMode: true,
      historyFitKey: "hernan|24h",
      selection: { kind: "stop", id: "stop-1" },
      intent: { id: "stop-1", source: "sidebar", seq: 1 },
    }).nextState;

    const cleared = decideCameraAction(state, {
      mapReady: true,
      historyMode: true,
      historyFitKey: "hernan|24h",
      selection: { kind: null, id: null },
      intent: { id: null, source: "clear", seq: 2 },
    });
    expect(cleared.action).toEqual({ type: "none" });
  });

  it("handles deep-link URL selection in one move without double-fitting history", () => {
    const state = createCameraControllerState();
    const r = decideCameraAction(state, {
      mapReady: true,
      historyMode: true,
      historyFitKey: "hernan|custom|2026-12-26|2026-12-27",
      selection: { kind: "stop", id: "stop-1" },
      intent: { id: "stop-1", source: "url", seq: 0 },
    });
    expect(r.action).toEqual({ type: "focusStop", stopId: "stop-1" });
    expect(r.nextState.lastFittedRangeKey).toBe("hernan|custom|2026-12-26|2026-12-27");
  });

  it("allows explicit Fit all / Recenter even after manual interaction", () => {
    const state = markUserCameraInteraction(createCameraControllerState());
    const r = requestExplicitFitAll(state, "hernan|24h");
    expect(r.action).toEqual({ type: "fitHistory" });
    expect(r.nextState.userInteracted).toBe(false);
  });
});

describe("isPointInVisibleViewport", () => {
  const viewport = { width: 1280, height: 800 };
  const padding = { top: 64, bottom: 40, left: 380, right: 40 };

  it("returns true for points comfortably inside the visible map area", () => {
    expect(isPointInVisibleViewport({ x: 700, y: 400 }, viewport, padding)).toBe(true);
  });

  it("returns false for points behind the sidebar or near edges", () => {
    expect(isPointInVisibleViewport({ x: 200, y: 400 }, viewport, padding)).toBe(false);
    expect(isPointInVisibleViewport({ x: 1260, y: 400 }, viewport, padding)).toBe(false);
    expect(isPointInVisibleViewport({ x: 700, y: 30 }, viewport, padding)).toBe(false);
  });
});
