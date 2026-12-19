import { describe, expect, it } from "vitest";
import type { RecorderLocation } from "@/types/contracts";
import {
  filterLocations,
  rejectImplausibleSpeedJumps,
  rejectOutAndBackSpikes,
} from "./filter";

function loc(
  tst: number,
  lat: number,
  lon: number,
  acc?: number,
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

describe("rejectOutAndBackSpikes", () => {
  it("drops B in A→B→A spike within 20 minutes", () => {
    const base = loc(1_000, 30.0, -97.0);
    const spike = loc(1_100, 30.0008, -97.0);
    const back = loc(1_200, 30.00005, -97.0);
    const out = rejectOutAndBackSpikes([base, spike, back]);
    expect(out.map((p) => p.tst)).toEqual([base.tst, back.tst]);
  });
});

describe("rejectImplausibleSpeedJumps", () => {
  it("drops a >500 m teleport above 250 km/h without confirmation", () => {
    const a = loc(0, 30.0, -97.0);
    const jump = loc(60, 30.05, -97.0);
    const out = rejectImplausibleSpeedJumps([a, jump]);
    expect(out).toHaveLength(1);
  });

  it("keeps teleport when next point confirms new location", () => {
    const a = loc(0, 30.0, -97.0);
    const jump = loc(60, 30.05, -97.0);
    const confirm = loc(120, 30.05001, -97.0);
    const out = rejectImplausibleSpeedJumps([a, jump, confirm]);
    expect(out).toHaveLength(3);
  });
});

describe("filterLocations", () => {
  it("removes low-accuracy fixes", () => {
    const out = filterLocations([
      loc(1, 30, -97, 50),
      loc(2, 30, -97, 150),
    ]);
    expect(out).toHaveLength(1);
  });
});