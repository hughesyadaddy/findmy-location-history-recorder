import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { analyzeTrack, parseTransitPackJson } from "@/lib/track/index";
import {
  movingDotsFollowSubwayTracks,
  simplifyServerTransport,
  simplifyTripTransport,
} from "@/lib/track/simpleMode";
import type {
  RecorderLocation,
  TransportInference,
  TripSegment,
} from "@/types/contracts";

const pack = parseTransitPackJson(
  JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../../../public/data/nyc-transit-pack.json"), "utf8"),
  ),
);

function pt(tst: number, lat: number, lon: number): RecorderLocation {
  return { tst, lat, lon, acc: 10, username: "u", device: "d", topic: "t" } as RecorderLocation;
}

function trip(mode: TransportInference["mode"], label: string): TripSegment {
  return {
    kind: "trip",
    id: "t1",
    startTst: 0,
    endTst: 600,
    distanceM: 3000,
    transport: {
      mode,
      label,
      confidence: "high",
      avgSpeedKmh: 15,
      maxSpeedKmh: 25,
      reason: "",
    },
  } as TripSegment;
}

describe("simple mode rules", () => {
  it("never keeps an auto Cycling label", () => {
    const out = simplifyTripTransport(trip("bike", "Cycling"), [], pack);
    expect(out.transport?.mode).toBe("car");
    expect(out.transport?.label).toBe("Driving");
  });

  it("turns generic Transit guesses into Driving", () => {
    const out = simplifyTripTransport(trip("transit", "Transit"), [], pack);
    expect(out.transport?.mode).toBe("car");
  });

  it("turns a server Cycling result on a road trip into Driving", () => {
    const server = { ...trip("bike", "Cycling").transport!, source: "geo-server" } as TransportInference;
    const local = trip("car", "Driving").transport!;
    const out = simplifyServerTransport(server, local, [], pack);
    expect(out.mode).toBe("car");
    expect(out.label).toBe("Driving");
  });

  it("does not treat dots far from tracks as following the subway", () => {
    const pts = [
      pt(0, 40.58, -73.83),
      pt(300, 40.57, -73.82),
      pt(600, 40.56, -73.81),
      pt(900, 40.55, -73.8),
    ];
    expect(movingDotsFollowSubwayTracks(pts, pack)).toBe(false);
  });
});

describe("real recorded trips", () => {
  const dir = "/workspace/fmt59";
  const have = fs.existsSync(path.join(dir, "jose-muller.rec"));
  function load(file: string): RecorderLocation[] {
    const out: RecorderLocation[] = [];
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const i = line.indexOf("{");
      if (i < 0) continue;
      try {
        const o = JSON.parse(line.slice(i));
        out.push(pt(+o.tst, o.lat, o.lon));
      } catch {
        /* skip */
      }
    }
    return out.sort((a, b) => a.tst - b.tst);
  }
  const et = (s: number) =>
    new Date(s * 1000).toLocaleString("en-US", {
      timeZone: "America/New_York",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

  it.skipIf(!have)("Animal trips are Driving and real subway commutes stay Subway", () => {
    const modes = (person: string) => {
      const locs = load(path.join(dir, person + ".rec"));
      const res = analyzeTrack(locs, locs, { transitPack: pack, nowTst: Math.floor(Date.now() / 1000) });
      return res.trips.map((t) => ({ at: et(t.startTst), mode: t.transport?.mode }));
    };
    const jose = modes("jose-muller");
    const hernan = modes("hernan-sanchez");
    const diego = modes("juan-diego-sanchez");
    expect(jose.find((t) => t.at === "12/25, 03:16")?.mode).toBe("car");
    expect(jose.find((t) => t.at === "12/25, 01:54")?.mode).toBe("car");
    expect(hernan.find((t) => t.at === "12/25, 01:52")?.mode).toBe("car");
    expect(hernan.find((t) => t.at === "12/25, 03:18")?.mode).toBe("car");
    expect(jose.find((t) => t.at === "12/24, 19:08")?.mode).toBe("car");
    expect(diego.find((t) => t.at === "12/25, 07:45")?.mode).toBe("subway");
    expect(diego.find((t) => t.at === "12/25, 16:28")?.mode).toBe("subway");
    for (const list of [jose, hernan, diego]) {
      expect(list.some((t) => t.mode === "bike")).toBe(false);
    }
  });
});
