import { describe, expect, it } from "vitest";
import type { RecorderLocation, TransportInference, TripSegment } from "@/types/contracts";
import { loadBundledTransitPack } from "@/lib/track/transitPack";
import {
  guardSparseBikeLocal,
  guardSparseBikeServer,
  sparseBikeEvidence,
  trimStationaryEnds,
} from "@/lib/track/sparseBikeGuard";

const BASE = 1_798_046_400;
function loc(dtS: number, lat: number, lon: number, acc = 20): RecorderLocation {
  return { username: "u", device: "d", topic: "t", lat, lon, tst: BASE + dtS, acc };
}

const bike = (extra: Partial<TransportInference> = {}): TransportInference => ({
  mode: "bike",
  label: "Cycling",
  confidence: "low",
  avgSpeedKmh: 6,
  maxSpeedKmh: 19,
  reason: "Mixed movement, then slow pace",
  ...extra,
});

function tripWith(t: TransportInference): TripSegment {
  return { kind: "trip", id: "t", startTst: BASE, endTst: BASE + 6000, distanceM: 6000, pointTsts: [], transport: t };
}

async function stationPoints(names: string[], dts: number[]) {
  const pack = await loadBundledTransitPack();
  return names.map((n, i) => {
    const c = pack.raw.subway.complexes.find(
      (x) => x.name === n && x.routes.some((r) => r.startsWith("7")),
    )!;
    return loc(dts[i]!, c.lat, c.lon);
  });
}

describe("sparse bike guard (screenshot case, Dec 23)", () => {
  it("labels the 12:17 Queens → Hudson Yards trip as the 7 train, not Cycling", async () => {
    const pack = await loadBundledTransitPack();
    // Stationary at the origin, fixes along the 7, one long jump under the
    // river, then stationary fixes at the destination that drag the average
    // speed under the subway matcher's 8 km/h minimum.
    const pts = await stationPoints(
      ["40 St-Lowery St", "40 St-Lowery St", "33 St-Rawson St", "33 St-Rawson St", "Court Sq", "Court Sq", "34 St-Hudson Yards", "34 St-Hudson Yards", "34 St-Hudson Yards"],
      [0, 300, 610, 920, 1230, 1540, 2470, 4640, 5880],
    );
    const local = guardSparseBikeLocal(tripWith(bike()), pts, [], pack);
    expect(local.transport?.mode).toBe("subway");
    expect(local.transport?.reason).toMatch(/7/);
    const server = guardSparseBikeServer(
      bike({ source: "geo-server" }),
      bike({ reason: "Mixed movement, then slow pace · peak 12 mph" }),
      pts,
      pack,
    );
    expect(server?.mode).toBe("subway");
    expect(server?.source).toBe("geo-local");
  });

  it("turns a sparse server bike result with long jumps into a non-bike mode", async () => {
    const pack = await loadBundledTransitPack();
    // 20:29 trip: two ~2.4 km jumps at 27–29 km/h, not along a subway line.
    const pts = [
      loc(0, 40.748, -73.99),
      loc(310, 40.7405, -73.99),
      loc(620, 40.7406, -73.9901),
      loc(930, 40.7220, -73.9760),
      loc(1240, 40.7060, -73.9580),
      loc(1550, 40.7059, -73.9581),
    ];
    expect(sparseBikeEvidence(pts, pack).sparse).toBe(true);
    const out = guardSparseBikeServer(bike({ source: "geo-server", reason: "Near a bike lane or path" }), bike(), pts, pack);
    expect(out).toBeDefined();
    expect(out?.mode).not.toBe("bike");
  });

  it("keeps a densely sampled bike-speed trip as Cycling", async () => {
    const pack = await loadBundledTransitPack();
    // ~1.3 km every 5 min (~16 km/h), away from subway tracks, continuous.
    const pts = Array.from({ length: 8 }, (_, i) => loc(i * 300, 40.60 + i * 0.0117, -73.75));
    expect(sparseBikeEvidence(pts, pack).sparse).toBe(false);
    expect(guardSparseBikeLocal(tripWith(bike()), pts, [], pack).transport?.mode).toBe("bike");
    expect(guardSparseBikeServer(bike({ source: "geo-server" }), bike(), pts, pack)).toBeUndefined();
  });

  it("never changes Citi Bike dock-to-dock trips or non-bike labels", async () => {
    const pack = await loadBundledTransitPack();
    const pts = [loc(0, 40.70, -73.99), loc(600, 40.73, -73.99), loc(900, 40.76, -73.99)];
    const citi = bike({ subtype: "citibike" });
    expect(guardSparseBikeLocal(tripWith(citi), pts, [], pack).transport).toBe(citi);
    expect(guardSparseBikeServer(citi, bike(), pts, pack)).toBeUndefined();
    const walk: TransportInference = { ...bike(), mode: "walk", label: "Walking" };
    expect(guardSparseBikeServer(walk, bike(), pts, pack)).toBeUndefined();
    expect(guardSparseBikeLocal(tripWith(walk), pts, [], pack).transport).toBe(walk);
  });

  it("trims stationary fixes at both ends but keeps the moving fixes", () => {
    const pts = [
      loc(0, 40.70, -73.99),
      loc(300, 40.7001, -73.99),
      loc(600, 40.72, -73.99),
      loc(900, 40.74, -73.99),
      loc(1200, 40.7401, -73.99),
      loc(1500, 40.7400, -73.9901),
    ];
    const trimmed = trimStationaryEnds(pts);
    expect(trimmed[0]).toBe(pts[1]);
    expect(trimmed[trimmed.length - 1]).toBe(pts[3]);
  });
});
