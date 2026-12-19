import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clear30DayCache,
  fetchLastLocations,
  fetchPeopleList,
  fetchPerson30DayLocations,
  toRecorderUtcParam,
} from "@/lib/api/recorder";
import { DEVICE_NAME } from "@/lib/config";
import { resetMockProvider } from "@/lib/mock/provider";

describe("recorder client", () => {
  afterEach(() => {
    clear30DayCache();
    resetMockProvider();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("formats UTC recorder bounds", () => {
    const d = new Date(Date.UTC(2026, 0, 15, 8, 9, 7));
    expect(toRecorderUtcParam(d)).toBe("2026-01-15T08:09:07");
  });

  it("fetchPeopleList returns mock device keys", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "1");
    resetMockProvider();
    const keys = await fetchPeopleList();
    expect(keys.length).toBeGreaterThan(3);
    expect(keys[0]).toMatch(/\/findmy$/);
  });

  it("fetchLastLocations defaults device to findmy", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "1");
    resetMockProvider();
    const list = await fetchLastLocations();
    expect(list.every((l) => l.device === DEVICE_NAME)).toBe(true);
  });

  it("caches 30-day locations for five minutes", async () => {
    vi.stubEnv("NEXT_PUBLIC_USE_MOCK", "1");
    resetMockProvider();
    vi.useFakeTimers();
    const first = await fetchPerson30DayLocations("friend01", DEVICE_NAME);
    expect(first.length).toBeGreaterThan(10);

    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const second = await fetchPerson30DayLocations("friend01", DEVICE_NAME);
    expect(second).toEqual(first);
    expect(fetchSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    await fetchPerson30DayLocations("friend01", DEVICE_NAME);
    vi.useRealTimers();
  });

  it("POSTs to live recorder endpoints and normalizes bare usernames", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ results: ["alice-smith", "bob/findmy"] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const keys = await fetchPeopleList();
    expect(keys).toEqual(["alice-smith/findmy", "bob/findmy"]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/api/0/list");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(init.cache).toBe("no-store");
  });

  it("fetchLastLocations omits device when user is omitted and filters client-side", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify([
            { username: "alice", device: "findmy", lat: 1, lon: 2, tst: 1700000000, name: "Alice Smith", face: "iVBORw0KGgo=" },
            { username: "alice", device: "iphone", lat: 1, lon: 2, tst: 1700000000 },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const rows = await fetchLastLocations();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.username).toBe("alice");
    expect(rows[0]?.device).toBe(DEVICE_NAME);
    expect(rows[0]?.face).toBe("iVBORw0KGgo=");

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/api/0/last");
    expect(String(init.body ?? "")).toBe("");
  });

  it("fetchLastLocations sends user and device when user is provided", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify([
            { username: "alice", device: "findmy", lat: 1, lon: 2, tst: 1700000000 },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const rows = await fetchLastLocations({ user: "alice" });
    expect(rows).toHaveLength(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const params = new URLSearchParams(String(init.body ?? ""));
    expect(params.get("user")).toBe("alice");
    expect(params.get("device")).toBe(DEVICE_NAME);
  });
});