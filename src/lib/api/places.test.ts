import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildStopPlaceKey,
  clearStopPlacesCache,
  deletePlaceOverride,
  resolveStopPlaces,
  savePlaceOverride,
} from "@/lib/api/places";
import { MOCK_DENSE_BUILDING } from "@/lib/mock/data";
import { resetMockProvider } from "@/lib/mock/provider";

const stop = {
  lat: MOCK_DENSE_BUILDING.lat,
  lon: MOCK_DENSE_BUILDING.lon,
  arriveTst: 1_700_000_000,
};

describe("places", () => {
  afterEach(() => {
    clearStopPlacesCache();
    resetMockProvider();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("builds deterministic stop keys", () => {
    expect(buildStopPlaceKey(stop)).toBe("40.7128,-74.0060:1700000000");
  });

  it("returns dense nearby places in mock mode", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "1");
    const resolved = await resolveStopPlaces("friend01", [stop]);
    const key = buildStopPlaceKey(stop);
    expect(resolved[key]?.nearby.length).toBeGreaterThanOrEqual(2);
  });

  it("save and delete override in mock mode", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "1");
    await resolveStopPlaces("friend01", [stop]);
    const saved = await savePlaceOverride({
      user: "friend01",
      lat: stop.lat,
      lon: stop.lon,
      radiusM: 60,
      name: "Vibe Fitness BQE",
      category: "gym",
    });
    expect(saved.name).toBe("Vibe Fitness BQE");

    const afterSave = await resolveStopPlaces("friend01", [stop]);
    expect(afterSave[buildStopPlaceKey(stop)]?.source).toBe("override");

    await deletePlaceOverride(saved.id);
    clearStopPlacesCache();
    const afterDelete = await resolveStopPlaces("friend01", [stop]);
    expect(afterDelete[buildStopPlaceKey(stop)]?.source).not.toBe("override");
  });

  it("calls live resolve API with credentials", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            results: {
              [buildStopPlaceKey(stop)]: {
                name: "Test",
                category: "place",
                categoryLabel: "Place",
                address: null,
                nearby: [],
                source: "google",
                confidence: "medium",
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await resolveStopPlaces("evan", [stop]);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.credentials).toBe("include");
    expect(init.cache).toBe("no-store");
  });
});