import { buildHotspotsGeoJson, buildStopsGeoJson } from "@/lib/map/geojson";
import type { StopSegment } from "@/types/contracts";
import { describe, expect, it } from "vitest";
import {
  dwellHeatWeight,
  formatGapPillLabel,
  formatPillDate,
  formatStopPillLabel,
  stopLabelPriority,
  truncatePillPlaceName,
  tripModeLineColor,
  tripRecencyStyle,
} from "@/lib/map/labels";

describe("stop and gap pill labels", () => {
  it("formats place and dwell on stop pills", () => {
    expect(formatStopPillLabel("Home", 11 * 3600 + 40 * 60)).toBe(
      "Home · 11h 40m",
    );
    expect(formatStopPillLabel("", 45 * 60)).toBe("Stop · 45m");
  });

  it("formats Find My off gap badges", () => {
    expect(formatGapPillLabel(42 * 60)).toBe("Find My off · 42m");
  });
});

describe("tripRecencyStyle", () => {
  it("keeps selected and newest trips bright", () => {
    expect(tripRecencyStyle(2, 5, true).lineOpacity).toBe(0.95);
    expect(tripRecencyStyle(2, 5, true).lineWidth).toBe(5);
    expect(tripRecencyStyle(0, 5, false).lineOpacity).toBe(0.95);
  });

  it("dims non-selected trips when another trip is selected", () => {
    const dimmed = tripRecencyStyle(0, 5, false, true);
    expect(dimmed.lineOpacity).toBe(0.12);
    expect(dimmed.lineWidth).toBe(1.8);
  });

  it("fades older trips into 0.22–0.38 band", () => {
    const oldest = tripRecencyStyle(4, 5, false);
    expect(oldest.lineOpacity).toBeGreaterThanOrEqual(0.22);
    expect(oldest.lineOpacity).toBeLessThanOrEqual(0.38);
    expect(oldest.lineWidth).toBeLessThan(3.25);
  });
});

describe("tripModeLineColor", () => {
  it("maps transport modes to vivid strokes", () => {
    expect(tripModeLineColor({ mode: "walk" } as never, "#ccc")).toBe("#10B981");
    expect(tripModeLineColor({ mode: "car" } as never, "#ccc")).toBe("#3B82F6");
    expect(tripModeLineColor(undefined, "#38BDF8")).toBe("#38BDF8");
  });

  it("uses MTA line color for selected subway trips", () => {
    expect(
      tripModeLineColor(
        {
          mode: "subway",
          transit: {
            system: "nyc-subway",
            legs: [
              {
                lines: ["7"],
                fromStation: "A",
                toStation: "B",
                colorHex: "#B933AD",
                textColorHex: "#FFFFFF",
              },
            ],
            transfers: [],
            signals: [],
          },
        } as never,
        "#ccc",
      ),
    ).toBe("#B933AD");
  });
});

describe("dwellHeatWeight", () => {
  it("weights long dwells higher than short stops", () => {
    const short = dwellHeatWeight(20 * 60);
    const long = dwellHeatWeight(10 * 3600);
    expect(long).toBeGreaterThan(short);
    expect(short).toBeGreaterThan(0.1);
    expect(long).toBeLessThanOrEqual(1);
  });
});

describe("stopLabelPriority", () => {
  it("prefers selected then hovered then dwell", () => {
    expect(
      stopLabelPriority(100, true, false),
    ).toBeGreaterThan(stopLabelPriority(10_000, false, true));
  });
});
describe("pill dates", () => {
  // 2026-12-25 03:16 ET and 2026-12-25 15:00 ET
  const dec25Early = Date.parse("2026-12-25T03:16:00-05:00") / 1000;
  const dec25Late = Date.parse("2026-12-25T15:00:00-05:00") / 1000;
  const dec24Night = Date.parse("2026-12-24T23:30:00-05:00") / 1000;
  const dec25Morning = Date.parse("2026-12-25T08:00:00-05:00") / 1000;
  const dec31 = Date.parse("2026-12-31T22:00:00-05:00") / 1000;
  const jan1 = Date.parse("2027-01-01T02:00:00-05:00") / 1000;

  it("shows a single compact date within one day", () => {
    expect(formatPillDate(dec25Early, dec25Late)).toBe("Dec 25");
  });

  it("shows a range when a stay or trip crosses midnight", () => {
    expect(formatPillDate(dec24Night, dec25Morning)).toBe("Dec 24–25");
    expect(formatPillDate(dec31, jan1)).toBe("Dec 31–Jan 1");
  });

  it("adds the date to stop pills", () => {
    expect(formatStopPillLabel("Home", 3600, dec24Night, dec25Morning)).toBe(
      "Home · 1h\nDec 24–25",
    );
    expect(formatStopPillLabel("Animal", 3600, dec25Early, dec25Late)).toBe(
      "Animal · 1h\nDec 25",
    );
  });
});

describe("fixed two-line stop pill labels", () => {
  const arrive = Date.parse("2026-12-17T23:00:00-05:00") / 1000;
  const leave = Date.parse("2026-12-18T01:04:00-05:00") / 1000;

  it("puts the place and whole duration above the date range", () => {
    const label = formatStopPillLabel("Sergio's Pad ☃️", 2 * 3600 + 4 * 60, arrive, leave);
    expect(label.split("\n")).toEqual(["Sergio's Pad ☃️ · 2h 4m", "Dec 17–18"]);
  });

  it("puts a single date on its own line", () => {
    const dec24 = Date.parse("2026-12-24T12:00:00-05:00") / 1000;
    expect(formatStopPillLabel("Sergio's Pad ☃️", 24 * 60, dec24, dec24 + 1440).split("\n"))
      .toEqual(["Sergio's Pad ☃️ · 24m", "Dec 24"]);
  });

  it("keeps dates across month and year boundaries on the second line", () => {
    const start = Date.parse("2026-12-31T23:59:40-05:00") / 1000;
    const end = Date.parse("2027-01-01T00:00:00-05:00") / 1000;
    expect(formatStopPillLabel("Home", 20, start, end).split("\n"))
      .toEqual(["Home · <1m", "Dec 31–Jan 1"]);
  });

  it("truncates only the place name and preserves duration and date", () => {
    const label = formatStopPillLabel(
      "A Very Long Community Center and Event Hall Name",
      2 * 3600 + 4 * 60,
      arrive,
      leave,
    );
    const lines = label.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^A Very Long.+… · 2h 4m$/);
    expect(Array.from(lines[0]!.split(" · ")[0]!).length).toBeLessThanOrEqual(28);
    expect(lines[1]).toBe("Dec 17–18");
  });

  it("leaves names at the length limit intact", () => {
    const name = "abcdefghijklmnopqrstuvwxyzab";
    expect(name).toHaveLength(28);
    expect(truncatePillPlaceName(name)).toBe(name);
    expect(truncatePillPlaceName(name + "c")).toBe(name.slice(0, 27) + "…");
  });

  it("truncates wide characters and preserves complete emoji", () => {
    const wide = truncatePillPlaceName("W".repeat(40));
    expect(wide).toBe("W".repeat(19) + "…");

    for (const emoji of ["👨‍👩‍👧‍👦", "☃️"]) {
      const label = formatStopPillLabel(emoji.repeat(30), 7440, arrive, leave);
      const place = label.split("\n")[0]!.split(" · ")[0]!;
      expect(place.endsWith("…")).toBe(true);
      expect(place.slice(0, -1).split(emoji).every((part) => part === "")).toBe(true);
      expect(label.split("\n")[0]).toContain(" · 2h 4m");
    }
  });

  it("normalizes line breaks and whitespace inside place names", () => {
    expect(formatStopPillLabel("  Sergio's\r\n  Pad ☃️  ", 7440, arrive, leave).split("\n"))
      .toEqual(["Sergio's Pad ☃️ · 2h 4m", "Dec 17–18"]);
    expect(formatStopPillLabel(" \n ", 0, arrive).split("\n")).toEqual(["Stop · <1m", "Dec 17"]);
    expect(truncatePillPlaceName("a".repeat(26) + " following words")).toBe(
      "a".repeat(26) + "…",
    );
  });

  it("uses the same label for map stops and truncates out-and-back and hotspot names", () => {
    const name = "A Very Long Community Center and Event Hall Name";
    const a: StopSegment = { kind: "stop", id: "a", arriveTst: arrive, leaveTst: arrive + 7440, lat: 0, lon: 0 };
    const b: StopSegment = { kind: "stop", id: "b", arriveTst: leave + 3600, leaveTst: leave + 7200, lat: 0, lon: 0 };
    const normal = buildStopsGeoJson([a], { selectedId: "a", placeNames: { a: name } });
    expect(normal.features[0]!.properties!.pillLabel).toBe(
      formatStopPillLabel(name, 7440, arrive, arrive + 7440),
    );
    expect(normal.features[0]!.properties!.placeName).toBe(name);

    const roundTrip = buildStopsGeoJson([a, b], {
      selectedId: null,
      originStopId: "a",
      destStopId: "b",
      placeNames: { a: name, b: name },
    });
    expect(roundTrip.features[0]!.properties!.pillLabel).toBe(truncatePillPlaceName(name));
    expect(roundTrip.features[1]!.properties!.pillLabel).toBe("");

    const hotspots = buildHotspotsGeoJson([
      { id: "h1", lat: 0, lon: 0, visitCount: 2, totalDwellS: 7440, lastVisitTst: leave, label: name },
      { id: "h2", lat: 0, lon: 0, visitCount: 1, totalDwellS: 600, lastVisitTst: leave },
    ]);
    expect(hotspots.features.map((f) => f.properties!.label)).toEqual([
      truncatePillPlaceName(name),
      "",
    ]);
  });
});
