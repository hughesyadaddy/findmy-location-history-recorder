import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecorderLocation, TripSegment } from "@/types/contracts";
import {
  __resetTripsClientCacheForTests,
  __shouldEnrichTripForTests,
  classifyTripsWithServer,
  hasVerifiedGeoLocalTransport,
  isDegradedServerClassifyResult,
} from "./tripsClient";

vi.mock("@/lib/config", () => ({
  isMockEnabled: vi.fn(() => false),
}));

vi.mock("@/lib/api/client", () => ({
  apiFetch: vi.fn(),
  assertOk: vi.fn(async (res: Response) => {
    if (!res.ok) throw new Error(String(res.status));
  }),
}));

import { isMockEnabled } from "@/lib/config";
import { apiFetch } from "@/lib/api/client";

const trip = (id: string): TripSegment => ({
  kind: "trip",
  id,
  startTst: 1_700_000_000,
  endTst: 1_700_001_000,
  distanceM: 1200,
  pointTsts: [1_700_000_000, 1_700_001_000],
  transport: {
    mode: "bike",
    label: "Cycling",
    confidence: "low",
    avgSpeedKmh: 14,
    maxSpeedKmh: 18,
    reason: "Moderate speed",
  },
});

const loc: RecorderLocation = {
  username: "u",
  device: "d",
  topic: "t",
  lat: 40.75,
  lon: -73.99,
  tst: 1_700_000_500,
};

describe("classifyTripsWithServer", () => {
  afterEach(() => {
    __resetTripsClientCacheForTests();
    vi.mocked(apiFetch).mockReset();
    vi.mocked(isMockEnabled).mockReturnValue(false);
  });

  it("returns {} in mock mode without calling the API", async () => {
    vi.mocked(isMockEnabled).mockReturnValue(true);
    const out = await classifyTripsWithServer([trip("t1")], [loc]);
    expect(out).toEqual({});
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("batches up to 25 trips per request", async () => {
    const trips = Array.from({ length: 30 }, (_, i) => trip(`t${i}`));
    vi.mocked(apiFetch).mockImplementation(async () => ({
      ok: true,
      json: async () => ({ results: {} }),
    }) as Response);

    await classifyTripsWithServer(trips, [loc]);
    expect(apiFetch).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(
      vi.mocked(apiFetch).mock.calls[0]![1]!.body as string,
    );
    expect(firstBody.trips).toHaveLength(25);
  });

  it("fails gracefully when the API errors", async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error("network"));
    const out = await classifyTripsWithServer([trip("t1")], [loc]);
    expect(out).toEqual({});
  });

  it("does not let a server Walking result override a local leg with a fast segment", async () => {
    const fastLeg: TripSegment = {
      ...trip("leg-home"),
      transport: {
        mode: "car",
        label: "Driving",
        confidence: "low",
        avgSpeedKmh: 6.9,
        maxSpeedKmh: 28.7,
        reason: "Road speeds",
      },
    };
    vi.mocked(apiFetch).mockResolvedValue({
      ok: true,
      json: async () => ({
        results: {
          "leg-home": {
            mode: "walk",
            label: "Walking",
            confidence: "low",
            reason: "Slow pace near a walking or bike path",
            signals: ["Near a bike lane or path"],
            source: "geo-server",
          },
        },
      }),
    } as Response);
    const out = await classifyTripsWithServer([fastLeg], [loc]);
    expect(out["leg-home"]).toBeUndefined();
  });

  it("still applies a server Walking result when the local leg never exceeds 12 km/h", async () => {
    const slowLeg: TripSegment = {
      ...trip("slow"),
      transport: {
        mode: "bike",
        label: "Cycling",
        confidence: "low",
        avgSpeedKmh: 4,
        maxSpeedKmh: 7,
        reason: "Slow",
      },
    };
    vi.mocked(apiFetch).mockResolvedValue({
      ok: true,
      json: async () => ({
        results: {
          slow: {
            mode: "walk",
            label: "Walking",
            confidence: "low",
            reason: "Slow pace",
            signals: [],
            source: "geo-server",
          },
        },
      }),
    } as Response);
    const out = await classifyTripsWithServer([slowLeg], [loc]);
    expect(out.slow?.mode).toBe("walk");
  });

  it("merges classify results by trip id", async () => {
    vi.mocked(apiFetch).mockResolvedValue({
      ok: true,
      json: async () => ({
        results: {
          t1: {
            mode: "car",
            label: "Driving",
            confidence: "high",
            reason: "Expressway",
            avgSpeedKmh: 42,
            maxSpeedKmh: 55,
            signals: ["Highway / expressway"],
            source: "geo-server",
          },
        },
      }),
    } as Response);

    const out = await classifyTripsWithServer([trip("t1")], [loc]);
    expect(out.t1?.mode).toBe("car");
    expect(out.t1?.source).toBe("geo-server");
    expect(out.t1?.reason).toBe("Expressway");
  });

  it("skips verified geo-local MTA subway trips (no API call)", async () => {
    const subwayTrip: TripSegment = {
      ...trip("mta1"),
      transport: {
        mode: "subway",
        label: "Subway",
        confidence: "high",
        avgSpeedKmh: 28,
        maxSpeedKmh: 35,
        reason: "F train",
        source: "geo-local",
        transit: {
          system: "nyc-subway",
          legs: [
            {
              lines: ["F"],
              fromStation: "Jay St",
              toStation: "Lexington Av/63 St",
              colorHex: "#ff6319",
              textColorHex: "#ffffff",
            },
          ],
          transfers: [],
          signals: [],
        },
      },
    };
    const out = await classifyTripsWithServer([subwayTrip], [loc]);
    expect(out).toEqual({});
    expect(apiFetch).not.toHaveBeenCalled();
    expect(__shouldEnrichTripForTests(subwayTrip, [loc], undefined)).toBe(false);
    expect(hasVerifiedGeoLocalTransport(subwayTrip.transport!)).toBe(true);
  });

  it("ignores degraded osm_degraded server results (does not overwrite local labels)", async () => {
    const ambiguousTrip: TripSegment = {
      ...trip("t-deg"),
      transport: {
        mode: "subway",
        label: "Subway",
        confidence: "low",
        avgSpeedKmh: 14,
        maxSpeedKmh: 18,
        reason: "Ambiguous",
        source: "geo-local",
      },
    };
    vi.mocked(apiFetch).mockResolvedValue({
      ok: true,
      json: async () => ({
        results: {
          "t-deg": {
            mode: "bike",
            label: "Cycling",
            confidence: "low",
            reason: "Moderate speed",
            signals: ["osm_degraded:ConnectError"],
            source: "geo-server",
          },
        },
      }),
    } as Response);

    const out = await classifyTripsWithServer([ambiguousTrip], [loc]);
    expect(out["t-deg"]).toBeUndefined();
    expect(isDegradedServerClassifyResult({
      mode: "bike",
      signals: ["osm_degraded:ConnectError"],
      source: "geo-server",
    })).toBe(true);
    expect(isDegradedServerClassifyResult({
      mode: "bike",
      signals: [],
      source: "kinematic",
    })).toBe(true);
  });

  it("ignores kinematic source responses from the server", async () => {
    vi.mocked(apiFetch).mockResolvedValue({
      ok: true,
      json: async () => ({
        results: {
          t1: {
            mode: "bike",
            label: "Cycling",
            confidence: "low",
            source: "kinematic",
            signals: ["osm_degraded:ConnectError"],
          },
        },
      }),
    } as Response);

    const out = await classifyTripsWithServer([trip("t1")], [loc]);
    expect(out.t1).toBeUndefined();
  });
});