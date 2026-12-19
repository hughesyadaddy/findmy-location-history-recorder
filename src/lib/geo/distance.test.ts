import { describe, expect, it } from "vitest";
import {
  bearingDegrees,
  boundingBox,
  douglasPeucker,
  haversineMeters,
  pathLengthM,
  weightedCentroid,
} from "./distance";

describe("haversineMeters", () => {
  it("returns ~0 for identical points", () => {
    expect(haversineMeters(30, -97, 30, -97)).toBeLessThan(1);
  });

  it("matches a known short baseline (~111 m per 0.001° lat)", () => {
    const d = haversineMeters(30, -97, 30.001, -97);
    expect(d).toBeGreaterThan(100);
    expect(d).toBeLessThan(125);
  });
});

describe("bearingDegrees", () => {
  it("is due north for northward travel", () => {
    expect(bearingDegrees(30, -97, 31, -97)).toBeCloseTo(0, 0);
  });
});

describe("weightedCentroid", () => {
  it("weights tighter accuracy fixes higher", () => {
    const c = weightedCentroid([
      { lat: 30, lon: -97, acc: 80 },
      { lat: 30.001, lon: -97, acc: 10 },
    ]);
    expect(c.lat).toBeGreaterThan(30.0005);
  });
});

describe("boundingBox", () => {
  it("envelops all points", () => {
    const box = boundingBox([
      { lat: 1, lon: 2 },
      { lat: 3, lon: 4 },
    ]);
    expect(box).toEqual({
      minLat: 1,
      minLon: 2,
      maxLat: 3,
      maxLon: 4,
    });
  });
});

describe("douglasPeucker", () => {
  it("collapses nearly collinear points", () => {
    const pts = [
      { lat: 30, lon: -97 },
      { lat: 30.0001, lon: -97 },
      { lat: 30.0002, lon: -97 },
    ];
    const out = douglasPeucker(pts, 15);
    expect(out.length).toBe(2);
  });
});

describe("pathLengthM", () => {
  it("sums segment lengths", () => {
    const len = pathLengthM([
      { lat: 30, lon: -97 },
      { lat: 30.001, lon: -97 },
    ]);
    expect(len).toBeGreaterThan(100);
  });
});