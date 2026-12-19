import { describe, expect, it } from "vitest";
import {
  smoothLineCoordinates,
  smoothTwoPointArc,
} from "@/lib/map/smooth";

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

  it("bends A→B and B→A to opposite sides of the chord", () => {
    const a: [number, number] = [-122.34, 47.6];
    const b: [number, number] = [-122.33, 47.605];
    const forward = smoothTwoPointArc(a, b, 12);
    const reverse = smoothTwoPointArc(b, a, 12);
    const midIdx = Math.floor(forward.length / 2);
    const f = forward[midIdx]!;
    const r = reverse[midIdx]!;
    const chordMid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const sideF = (f[0] - chordMid[0]) * (b[1] - a[1]) - (f[1] - chordMid[1]) * (b[0] - a[0]);
    const sideR = (r[0] - chordMid[0]) * (b[1] - a[1]) - (r[1] - chordMid[1]) * (b[0] - a[0]);
    expect(sideF).not.toBe(0);
    expect(sideR).not.toBe(0);
    expect(Math.sign(sideF)).toBe(-Math.sign(sideR));
  });

  it("fans repeated corridor trips with increasing lateral offset", () => {
    const a: [number, number] = [-122.34, 47.6];
    const b: [number, number] = [-122.33, 47.605];
    const first = smoothTwoPointArc(a, b, 12, { fanIndex: 0 });
    const second = smoothTwoPointArc(a, b, 12, { fanIndex: 1 });
    const mid = Math.floor(first.length / 2);
    const d0 = Math.hypot(
      first[mid]![0] - ((a[0] + b[0]) / 2),
      first[mid]![1] - ((a[1] + b[1]) / 2),
    );
    const d1 = Math.hypot(
      second[mid]![0] - ((a[0] + b[0]) / 2),
      second[mid]![1] - ((a[1] + b[1]) / 2),
    );
    expect(d1).toBeGreaterThan(d0);
  });
});