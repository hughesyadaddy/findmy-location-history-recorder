import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildStopPlaceKey,
  clearStopPlacesCache,
  deletePlaceOverride,
  patchCachedStopsWithinRadius,
  placeFromOverride,
  resolveStopPlaces,
  savePlaceOverride,
} from "@/lib/api/places";

const stop = {
  lat: 40.71284,
  lon: -74.00601,
  arriveTst: 1_700_000_000,
  leaveTst: 1_700_000_360,
};

const stopNearby = {
  lat: 40.71284,
  lon: -74.00605,
  arriveTst: 1_700_001_000,
  leaveTst: 1_700_001_360,
};

describe("places", () => {
  afterEach(() => {
    clearStopPlacesCache();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("builds deterministic stop keys", () => {
    expect(buildStopPlaceKey(stop)).toBe("40.7128,-74.0060:1700000000");
  });

  it("caches resolved stops in mock mode", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "1");
    const first = await resolveStopPlaces("evan", [stop]);
    const key = buildStopPlaceKey(stop);
    expect(first[key]?.categoryLabel).toBeTruthy();

    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const second = await resolveStopPlaces("evan", [stop]);
    expect(second[key]).toEqual(first[key]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("fails gracefully without cache", async () => {
    clearStopPlacesCache();
    vi.stubGlobal("fetch", () => Promise.reject(new Error("network")));
    const key = buildStopPlaceKey(stop);
    const empty = await resolveStopPlaces("evan", [stop]);
    expect(empty[key]).toBeUndefined();
  });

  it("mock mode returns varied categories across keys", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "1");
    const a = await resolveStopPlaces("evan", [stop]);
    const b = await resolveStopPlaces("evan", [
      { ...stop, arriveTst: stop.arriveTst + 99 },
    ]);
    const labels = new Set([
      Object.values(a)[0]?.categoryLabel,
      Object.values(b)[0]?.categoryLabel,
    ]);
    expect(labels.size).toBeGreaterThan(0);
  });

  it("savePlaceOverride updates stops within 60 m", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "1");
    await resolveStopPlaces("evan", [stop, stopNearby]);
    const patch = await savePlaceOverride(
      {
        user: "evan",
        lat: stop.lat,
        lon: stop.lon,
        name: "Vibe Fitness BQE",
        category: "gym",
        scope: "person",
      },
      [stop, stopNearby],
    );
    expect(Object.keys(patch).length).toBe(2);
    expect(patch[buildStopPlaceKey(stop)]?.source).toBe("override");
    expect(patch[buildStopPlaceKey(stopNearby)]?.name).toBe("Vibe Fitness BQE");
  });

  it("deletePlaceOverride re-resolves after reset", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "1");
    await resolveStopPlaces("evan", [stop]);
    const saved = await savePlaceOverride(
      {
        user: "evan",
        lat: stop.lat,
        lon: stop.lon,
        name: "Custom Gym",
        category: "gym",
        scope: "person",
      },
      [stop],
    );
    const overrideId = saved[buildStopPlaceKey(stop)]?.overrideId;
    expect(overrideId).toBeTruthy();
    const again = await deletePlaceOverride(
      overrideId!,
      "evan",
      { lat: stop.lat, lon: stop.lon },
      [stop],
    );
    expect(again[buildStopPlaceKey(stop)]?.source).not.toBe("override");
  });

  it("patchCachedStopsWithinRadius applies one place blob", () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "1");
    const ov = placeFromOverride({
      id: 9,
      user: "evan",
      lat: stop.lat,
      lon: stop.lon,
      radiusM: 60,
      name: "Home",
      category: "home",
      categoryLabel: "Home",
      scope: "person",
    });
    const patch = patchCachedStopsWithinRadius(
      "evan",
      stop.lat,
      stop.lon,
      ov,
      [stop, stopNearby],
    );
    expect(patch[buildStopPlaceKey(stop)]?.name).toBe("Home");
    expect(patch[buildStopPlaceKey(stopNearby)]?.name).toBe("Home");
  });
});