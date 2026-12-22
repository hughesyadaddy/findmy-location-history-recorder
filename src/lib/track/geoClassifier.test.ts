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

  it("kinematic fallback without transit pack never returns subway", () => {
    const start = 1_700_000_100;
    const durationS = 28 * 60;
    const points = [
      loc(start, 34.05, -118.25, 82),
      loc(start + 12 * 60, 34.06, -118.22, 88),
      loc(start + durationS, 34.07, -118.19, 90),
    ];
    const result = classifyTripGeo({
      trip: { ...tripStub(start, start + durationS), distanceM: 4800 },
      points,
      gaps: [],
    });
    expect(result.mode).not.toBe("subway");
    expect(result.transit?.legs?.length ?? 0).toBe(0);
  });

  it("NYC gap trip away from subway tracks stays non-subway without matcher legs", () => {
    const start = 1_700_002_000;
    const coords: [number, number][] = [
      [40.625, -74.12],
      [40.63, -74.1],
      [40.638, -74.08],
      [40.645, -74.04],
      [40.655, -73.99],
      [40.665, -73.94],
    ];
    let tst = start;
    const points: RecorderLocation[] = [];
    for (const [lat, lon] of coords) {
      points.push(loc(tst, lat, lon, 12));
      tst += 90;
    }
    tst += 300;
    for (let i = 0; i < 3; i++) {
      const [lat, lon] = coords[coords.length - 1]!;
      points.push(loc(tst, lat + i * 0.002, lon + i * 0.002, 15));
      tst += 120;
    }
    const result = classifyTripGeo({
      trip: { ...tripStub(start, tst), distanceM: 6200 },
      points,
      gaps: [
        {
          kind: "gap",
          id: "gap-bqe",
          startTst: start + 450,
          endTst: start + 750,
          durationS: 300,
          fromLat: 40.638,
          fromLon: -74.08,
          toLat: 40.645,
          toLon: -74.04,
          movedM: 2500,
        },
      ],
      pack,
    });
    expect(result.mode).not.toBe("subway");
    expect(result.transit?.legs?.length ?? 0).toBe(0);
  });
});