import { beforeAll, describe, expect, it } from "vitest";
import type { RecorderLocation, TripSegment } from "@/types/contracts";
import {
  classifyNycTripRules,
  extractDominantMotorizedLeg,
  matchBusLeg,
  splitTripIntoLegs,
} from "./nycModeRules";
import { loadBundledTransitPack, type TransitPackIndex } from "./transitPack";

function loc(tst: number, lat: number, lon: number, acc = 15): RecorderLocation {
  return { tst, lat, lon, username: "u", device: "d", topic: "t", acc };
}

function tripStub(startTst: number, endTst: number, distanceM = 2000): TripSegment {
  return {
    kind: "trip",
    id: `trip-${startTst}`,
    startTst,
    endTst,
    distanceM,
    pointTsts: [],
  };
}

let pack: TransitPackIndex;

beforeAll(async () => {
  pack = await loadBundledTransitPack();
});

describe("splitTripIntoLegs (Gong et al. 2012)", () => {
  it("splits walking access/egress legs around a motorized core leg", () => {
    const t0 = 1_700_000_000;
    // Walk ~250 m over 5 min (~3 km/h), then ride ~3.5 km over 8 min (~26 km/h), then walk ~200 m over 4 min (~3 km/h)
    const points: RecorderLocation[] = [
      loc(t0, 40.7400, -73.9900),
      loc(t0 + 150, 40.7411, -73.9900),
      loc(t0 + 300, 40.7422, -73.9900),
      // Motorized leg
      loc(t0 + 540, 40.7580, -73.9900),
      loc(t0 + 780, 40.7740, -73.9900),
      // Walk egress
      loc(t0 + 900, 40.7749, -73.9900),
      loc(t0 + 1020, 40.7758, -73.9900),
    ];
    const legs = splitTripIntoLegs(points);
    expect(legs.map((l) => l.kind)).toEqual(["walk", "motorized", "walk"]);
    const core = extractDominantMotorizedLeg(legs);
    expect(core).not.toBeNull();
    expect(core!.avgSpeedKmh).toBeGreaterThan(20);
  });

  it("classifies a pure slow walk (<= 6 km/h avg, <= 10 km/h max) as walk", () => {
    const t0 = 1_700_001_000;
    const points: RecorderLocation[] = [
      loc(t0, 40.7400, -73.9900),
      loc(t0 + 180, 40.7418, -73.9900),
      loc(t0 + 360, 40.7436, -73.9900),
      loc(t0 + 540, 40.7454, -73.9900),
    ];
    const res = classifyNycTripRules({
      trip: tripStub(t0, t0 + 540, 600),
      points,
      gaps: [],
      pack,
    });
    expect(res?.mode).toBe("walk");
    expect(res?.label).toBe("Walking");
  });
});

describe("matchBusLeg (MTA Bus GTFS)", () => {
  it("matches a surface trip following an MTA bus route below 55 mph", () => {
    const route = pack.busRoutes.find((r) => r.polyline.length >= 6);
    expect(route).toBeTruthy();
    const poly = route!.polyline;
    const t0 = 1_700_002_000;
    // Sample 5 vertices along the bus route at ~15 km/h
    const idxs = [0, 1, 2, 3, 4];
    const points: RecorderLocation[] = [];
    let tst = t0;
    for (let i = 0; i < idxs.length; i++) {
      const [lat, lon] = poly[idxs[i]!]!;
      if (i > 0) {
        const [pLat, pLon] = poly[idxs[i - 1]!]!;
        const dM = Math.hypot((lat - pLat) * 111320, (lon - pLon) * 84000);
        tst += Math.max(60, Math.round((dM / (15_000 / 3600))));
      }
      points.push(loc(tst, lat, lon, 15));
    }
    const legs = splitTripIntoLegs(points);
    const core = extractDominantMotorizedLeg(legs);
    expect(core).not.toBeNull();
    const bus = matchBusLeg(core!, pack);
    expect(bus?.mode).toBe("transit");
    expect(bus?.subtype).toBe("bus");
    expect(bus?.label).toBe("Bus");
  });

  it("rejects highway speed (>= 55 mph) on a bus corridor as non-bus", () => {
    const route = pack.busRoutes.find((r) => r.polyline.length >= 6);
    const poly = route!.polyline;
    const t0 = 1_700_003_000;
    const points: RecorderLocation[] = [];
    let tst = t0;
    for (let i = 0; i < 5; i++) {
      const [lat, lon] = poly[i]!;
      if (i > 0) {
        const [pLat, pLon] = poly[i - 1]!;
        const dM = Math.hypot((lat - pLat) * 111320, (lon - pLon) * 84000);
        // 100 km/h (> 55 mph)
        tst += Math.max(10, Math.round((dM / (100_000 / 3600))));
      }
      points.push(loc(tst, lat, lon, 15));
    }
    const legs = splitTripIntoLegs(points);
    const core = extractDominantMotorizedLeg(legs);
    expect(core).not.toBeNull();
    expect(matchBusLeg(core!, pack)).toBeNull();
  });
});

describe("classifyNycTripRules — Bike vs sparse jump & Subway track gate", () => {
  it("never classifies a sparse multi-km jump as Cycling", () => {
    const t0 = 1_700_004_000;
    // Sparse jump across Queens/Brooklyn (~6 km over 25 min -> 14 km/h avg, would have been Bike before)
    const points: RecorderLocation[] = [
      loc(t0, 40.5800, -74.1600, 20),
      loc(t0 + 15 * 60, 40.6100, -74.1000, 20),
      loc(t0 + 25 * 60, 40.6200, -74.0900, 20),
    ];
    const res = classifyNycTripRules({
      trip: tripStub(t0, t0 + 25 * 60, 6200),
      points,
      gaps: [],
      pack,
    });
    expect(res?.mode).not.toBe("bike");
    expect(res?.mode).not.toBe("subway");
  });

  it("does NOT guess Cycling from speed alone on a 15 km/h NYC surface drive", () => {
    const t0 = 1_700_005_000;
    // Steady 15 km/h along a Queens residential corridor (indistinguishable from city driving)
    const points: RecorderLocation[] = [
      loc(t0, 40.7100, -73.8000, 12),
      loc(t0 + 180, 40.7165, -73.8000, 12),
      loc(t0 + 360, 40.7230, -73.8000, 12),
      loc(t0 + 540, 40.7295, -73.8000, 12),
      loc(t0 + 720, 40.7360, -73.8000, 12),
    ];
    const res = classifyNycTripRules({
      trip: tripStub(t0, t0 + 720, 2900),
      points,
      gaps: [],
      pack,
    });
    expect(res?.mode).not.toBe("bike");
  });

  it("never labels a Home->Home loop near Citi Bike docks as Cycling", () => {
    const t0 = 1_700_006_000;
    const dock = { lat: 40.7527, lon: -73.9772 };
    const points: RecorderLocation[] = [
      loc(t0, dock.lat, dock.lon, 10),
      loc(t0 + 120, dock.lat + 0.008, dock.lon, 10),
      loc(t0 + 240, dock.lat + 0.015, dock.lon, 10),
      loc(t0 + 360, dock.lat + 0.008, dock.lon, 10),
      loc(t0 + 480, dock.lat + 0.0005, dock.lon, 10),
    ];
    const res = classifyNycTripRules({
      trip: tripStub(t0, t0 + 480, 3400),
      points,
      gaps: [],
      pack,
    });
    expect(res?.subtype).not.toBe("citibike");
    expect(res?.mode).not.toBe("bike");
  });
});
