import { describe, expect, it, beforeAll } from "vitest";
import type { RecorderLocation, TripSegment } from "@/types/contracts";
import { classifyTripGeo } from "./geoClassifier";
import { loadBundledTransitPack, type TransitPackIndex } from "./transitPack";

function loc(
  tst: number,
  lat: number,
  lon: number,
  acc = 18,
): RecorderLocation {
  return {
    tst,
    lat,
    lon,
    username: "u",
    device: "d",
    topic: "t",
    acc,
  };
}

function tripStub(startTst: number, endTst: number): TripSegment {
  return {
    kind: "trip",
    id: `trip-${startTst}`,
    startTst,
    endTst,
    distanceM: 1000,
    pointTsts: [],
  };
}

let pack: TransitPackIndex;

beforeAll(async () => {
  pack = await loadBundledTransitPack();
});

describe("classifyTripGeo", () => {
  it("classifies Citi Bike dock-to-dock urban ride", () => {
    const docks = pack.citibike.slice(0, 50);
    let best: [number, number, number, number] | null = null;
    for (let i = 0; i < docks.length; i++) {
      for (let j = i + 1; j < docks.length; j++) {
        const [lat1, lon1] = docks[i]!;
        const [lat2, lon2] = docks[j]!;
        const d = Math.hypot(lat1 - lat2, lon1 - lon2);
        if (d > 0.015 && d < 0.04) {
          best = [lat1, lon1, lat2, lon2];
          break;
        }
      }
      if (best) break;
    }
    expect(best).toBeTruthy();
    const [lat1, lon1, lat2, lon2] = best!;
    const start = 1_700_000_000;
    const durationS = 18 * 60;
    const points: RecorderLocation[] = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      points.push(
        loc(
          start + Math.round(durationS * t),
          lat1 + (lat2 - lat1) * t,
          lon1 + (lon2 - lon1) * t,
        ),
      );
    }
    const result = classifyTripGeo({
      trip: tripStub(start, start + durationS),
      points,
      gaps: [],
      pack,
    });
    expect(result.mode).toBe("bike");
    expect(result.subtype).toBe("citibike");
  });

  it("classifies LIRR-style commuter rail between stations", () => {
    const penn = pack.lirrById.get("lirr-105") ?? [...pack.lirrById.values()][0];
    const jamaica =
      pack.lirrById.get("lirr-269") ??
      [...pack.lirrById.values()].find((s) => s.name.includes("Jamaica"));
    expect(penn).toBeTruthy();
    expect(jamaica).toBeTruthy();
    const start = 1_700_000_000;
    const durationS = 22 * 60;
    const points: RecorderLocation[] = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      points.push(
        loc(
          start + Math.round(durationS * t),
          penn!.lat + (jamaica!.lat - penn!.lat) * t,
          penn!.lon + (jamaica!.lon - penn!.lon) * t,
        ),
      );
    }
    const result = classifyTripGeo({
      trip: tripStub(start, start + durationS),
      points,
      gaps: [],
      pack,
    });
    expect(result.mode).toBe("train");
    expect(result.subtype).toBe("commuter_rail");
  });

  it("classifies airport-to-airport flight", () => {
    const jfk = pack.airports.find((a) => a.code === "JFK")!;
    const lax = pack.airports.find((a) => a.code === "LAX")!;
    const start = 1_700_000_000;
    const durationS = 5 * 3600;
    const points = [
      loc(start, jfk.lat, jfk.lon),
      loc(start + durationS, lax.lat, lax.lon),
    ];
    const result = classifyTripGeo({
      trip: tripStub(start, start + durationS),
      points,
      gaps: [],
      pack,
    });
    expect(result.mode).toBe("plane");
    expect(result.confidence).toBe("high");
  });
});