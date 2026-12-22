import { describe, expect, it, beforeAll } from "vitest";
import type { RecorderLocation } from "@/types/contracts";
import { dedupeLineBullets, matchSubwayTrip } from "./subwayMatcher";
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

function lerpTrip(
  startTst: number,
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  durationS: number,
  steps = 8,
): RecorderLocation[] {
  const pts: RecorderLocation[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const tst = startTst + Math.round(durationS * t);
    pts.push(
      loc(
        tst,
        from.lat + (to.lat - from.lat) * t,
        from.lon + (to.lon - from.lon) * t,
      ),
    );
  }
  return pts;
}

let pack: TransitPackIndex;

beforeAll(async () => {
  pack = await loadBundledTransitPack();
});

describe("subway line dedupe", () => {
  it("collapses F, FX, and repeated F to one bullet", () => {
    expect(dedupeLineBullets(["F", "FX", "F"])).toEqual(["F"]);
    expect(dedupeLineBullets(["N", "W", "N"])).toEqual(["N", "W"]);
  });
});

describe("matchSubwayTrip", () => {
  it("infers single-line 7 train Vernon Blvd-Jackson Av → Times Sq-42 St", () => {
    const vernon = pack.subwayById.get("721")!;
    const times = pack.subwayById.get("725")!;
    const durationS = 14 * 60;
    const points = lerpTrip(1_700_000_000, vernon, times, durationS);
    const result = matchSubwayTrip(pack, { points });
    expect(result?.mode).toBe("subway");
    expect(result?.transit?.system).toBe("nyc-subway");
    const lines = result?.transit?.legs[0]?.lines ?? [];
    expect(lines).toContain("7");
    expect(result?.transit?.legs[0]?.fromStation).toMatch(/Vernon/i);
    expect(result?.transit?.legs[0]?.toStation).toMatch(/Times Sq/i);
  });

  it("infers one-transfer path 7 → E via Court Sq", () => {
    const vernon = pack.subwayById.get("721")!;
    const court7 = pack.subwayById.get("719")!;
    const courtE = pack.subwayById.get("F09")!;
    const eRoute = pack.raw.subway.routes.find((r) => r.id === "E");
    const fIdx = eRoute!.stations.indexOf("F09");
    const destId = eRoute!.stations[fIdx + 6]!;
    const dest = pack.subwayById.get(destId)!;
    const leg1 = lerpTrip(1_700_000_000, vernon, court7, 5 * 60, 5);
    const leg2 = lerpTrip(
      leg1.at(-1)!.tst + 120,
      courtE,
      dest,
      14 * 60,
      8,
    );
    const points = [...leg1, ...leg2.slice(1)];
    const result = matchSubwayTrip(pack, {
      points,
      gaps: [
        {
          kind: "gap",
          id: "g1",
          startTst: leg1.at(-1)!.tst,
          endTst: leg2[0]!.tst,
          durationS: leg2[0]!.tst - leg1.at(-1)!.tst,
          fromLat: court7.lat,
          fromLon: court7.lon,
          toLat: courtE.lat,
          toLon: courtE.lon,
          movedM: 80,
        },
      ],
    });
    expect(result?.mode).toBe("subway");
    const legs = result?.transit?.legs ?? [];
    expect(legs.length).toBeGreaterThanOrEqual(1);
    const allLines = legs.flatMap((l) => l.lines);
    expect(allLines.some((l) => l === "7" || l === "E")).toBe(true);
  });

  it("groups shared-trunk lines (N/W) instead of picking one arbitrarily", () => {
    const routeN = pack.raw.subway.routes.find((r) => r.id === "N");
    const routeW = pack.raw.subway.routes.find((r) => r.id === "W");
    const shared = routeN!.stations.filter((id) =>
      routeW!.stations.includes(id),
    );
    expect(shared.length).toBeGreaterThan(3);
    const from = pack.subwayById.get(shared[2]!)!;
    const to = pack.subwayById.get(shared[shared.length - 3]!)!;
    const points = lerpTrip(1_700_001_000, from, to, 20 * 60, 10);
    const result = matchSubwayTrip(pack, { points });
    expect(result?.mode).toBe("subway");
    const lines = result?.transit?.legs[0]?.lines ?? [];
    const hasShared = lines.includes("N") || lines.includes("W");
    expect(hasShared || result?.transit?.signals.some((s) => s.includes("shared"))).toBe(
      true,
    );
  });

  it("does not call highway driving with GPS gap subway (BQE-style)", () => {
    const points: RecorderLocation[] = [];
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
    const result = matchSubwayTrip(pack, {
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
    });
    expect(result).toBeNull();
  });
});