import { describe, expect, it } from "vitest";
import { smoothLineCoordinates } from "@/lib/map/smooth";

describe("smoothLineCoordinates", () => {
  it("returns more points than vertices for a polyline", () => {
    const line: [number, number][] = [
      [-122.34, 47.6],
      [-122.33, 47.605],
      [-122.32, 47.61],
    ];
    const smoothed = smoothLineCoordinates(line, 6);
    expect(smoothed.length).toBeGreaterThan(line.length);
    expect(smoothed[0]).toEqual(line[0]);
    expect(smoothed[smoothed.length - 1]).toEqual(line[line.length - 1]);
  });

  it("smooths two-point gaps without collapsing endpoints", () => {
    const a: [number, number] = [-122.34, 47.6];
    const b: [number, number] = [-122.33, 47.605];
    const smoothed = smoothLineCoordinates([a, b], 8);
    expect(smoothed.length).toBeGreaterThan(2);
    expect(smoothed[0]).toEqual(a);
    expect(smoothed[smoothed.length - 1]).toEqual(b);
  });
});