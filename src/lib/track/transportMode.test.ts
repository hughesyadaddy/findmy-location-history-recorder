import { describe, expect, it } from "vitest";
import type { RecorderLocation } from "@/types/contracts";
import { inferTransportMode } from "./transportMode";

function loc(
  tst: number,
  lat: number,
  lon: number,
): RecorderLocation {
  return {
    tst,
    lat,
    lon,
    username: "u",
    device: "d",
    topic: "t",
    acc: 15,
  };
}

describe("inferTransportMode", () => {
  it("does not aggressively guess subway inside NYC coverage", () => {
    const start = 1_700_000_000;
    const points: RecorderLocation[] = [];
    let tst = start;
    for (let i = 0; i < 6; i++) {
      points.push(loc(tst, 40.73 + i * 0.002, -73.99 + i * 0.002));
      tst += 300;
    }
    const result = inferTransportMode({
      points,
      gaps: [
        {
          kind: "gap",
          id: "g",
          startTst: start + 300,
          endTst: start + 900,
          durationS: 600,
          fromLat: 40.731,
          fromLon: -73.988,
          toLat: 40.734,
          toLon: -73.982,
          movedM: 400,
        },
      ],
      insideNycPack: true,
    });
    expect(result.mode).not.toBe("subway");
  });

  it("falls back to transit or unknown outside NYC without track data", () => {
    const start = 1_700_000_000;
    const points: RecorderLocation[] = [];
    let tst = start;
    for (let i = 0; i < 8; i++) {
      points.push(loc(tst, 30.27 + i * 0.008, -97.74 + i * 0.006));
      tst += 180;
    }
    const result = inferTransportMode({
      points,
      insideNycPack: false,
    });
    expect(result.mode).not.toBe("subway");
    expect(["transit", "car", "unknown", "bike", "walk"]).toContain(result.mode);
  });
});