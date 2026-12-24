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

  it("saving a global name drops cached labels nearby for every person", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "0");
    const key = buildStopPlaceKey(stop);
    const near = { ...stop, lat: stop.lat + 0.0008 }; // ~90 m north
    const far = { ...stop, lat: stop.lat + 0.01 }; // ~1.1 km north
    const resolveCalls: string[] = [];
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (String(url).includes("/overrides")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              override: { id: 1, user: "", lat: stop.lat, lon: stop.lon, radiusM: 100, name: "New Name", category: "gym", categoryLabel: "Gym", scope: "all" },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as { user: string };
      resolveCalls.push(body.user);
      return Promise.resolve(
        new Response(
          JSON.stringify({
            results: Object.fromEntries(
              [stop, near, far].map((s) => [
                buildStopPlaceKey(s),
                { name: "Old", category: "place", categoryLabel: "Place", address: null, nearby: [], source: "google", confidence: "medium" },
              ]),
            ),
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    await resolveStopPlaces("friend01", [stop, near, far]);
    await resolveStopPlaces("friend02", [stop, near, far]);
    expect(resolveCalls).toEqual(["friend01", "friend02"]);

    await savePlaceOverride({ user: "friend01", lat: stop.lat, lon: stop.lon, radiusM: 150, name: "New Name", category: "gym", scope: "all" });

    await resolveStopPlaces("friend02", [stop, near, far]);
    // friend02's nearby labels were invalidated too, so it refetches.
    expect(resolveCalls).toEqual(["friend01", "friend02", "friend02"]);
    expect(key).toBeTruthy();
  });

  it("deleting an override clears the whole cache", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "0");
    let resolves = 0;
    const fetchMock = vi.fn((url: string) => {
      if (String(url).includes("/overrides")) {
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }
      resolves += 1;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            results: { [buildStopPlaceKey(stop)]: { name: "Old", category: "place", categoryLabel: "Place", address: null, nearby: [], source: "google", confidence: "medium" } },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    await resolveStopPlaces("friend01", [stop]);
    await resolveStopPlaces("friend01", [stop]);
    expect(resolves).toBe(1);
    await deletePlaceOverride(1);
    await resolveStopPlaces("friend01", [stop]);
    expect(resolves).toBe(2);
  });
});
