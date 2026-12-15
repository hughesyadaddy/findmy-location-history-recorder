import { describe, expect, it } from "vitest";
import { parseLocationsResponse } from "@/lib/api/parseLocationsResponse";

const REALISTIC_WRAPPER = {
  status: 200,
  version: "0.2.3",
  data: [
    {
      _type: "location",
      tst: 1734220860,
      lat: 47.6101,
      lon: -122.2015,
      acc: 12,
      tid: "jb",
      username: "jonathan",
      device: "findmy",
      topic: "owntracks/jonathan/findmy",
      name: "Jonathan Barbour see",
    },
    {
      _type: "location",
      tst: "1734221160",
      lat: 47.611,
      lon: -122.202,
      acc: 8,
      tid: "jb",
      username: "jonathan",
      device: "findmy",
      topic: "owntracks/jonathan/findmy",
    },
    {
      _type: "location",
      lat: 47.612,
      lon: -122.203,
      username: "jonathan",
      device: "findmy",
    },
  ],
};

describe("parseLocationsResponse", () => {
  it("unwraps Recorder { data, status, version } and skips bad rows", () => {
    const pts = parseLocationsResponse(REALISTIC_WRAPPER);
    expect(pts).toHaveLength(2);
    expect(pts[0]!.tst).toBe(1734220860);
    expect(pts[0]!.name).toBe("Jonathan Barbour see");
    expect(pts[1]!.tst).toBe(1734221160);
  });

  it("accepts a plain location array", () => {
    const pts = parseLocationsResponse(REALISTIC_WRAPPER.data.slice(0, 2));
    expect(pts).toHaveLength(2);
  });

  it("accepts GeoJSON FeatureCollection", () => {
    const pts = parseLocationsResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [-122.2, 47.61] },
          properties: {
            tst: 1734220860,
            acc: 10,
            username: "u",
            device: "findmy",
          },
        },
      ],
    });
    expect(pts).toHaveLength(1);
    expect(pts[0]!.lon).toBe(-122.2);
    expect(pts[0]!.lat).toBe(47.61);
  });

  it("does not wrap a bare API envelope as a location row", () => {
    const pts = parseLocationsResponse({
      status: 200,
      version: "x",
      data: [],
    });
    expect(pts).toHaveLength(0);
  });

  it("fills username/device from defaults when omitted", () => {
    const pts = parseLocationsResponse(
      [
        {
          _type: "location",
          tst: 1734220860,
          lat: 1,
          lon: 2,
        },
      ],
      { user: "alice", device: "findmy" },
    );
    expect(pts[0]!.username).toBe("alice");
    expect(pts[0]!.device).toBe("findmy");
  });
});