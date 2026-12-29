import { describe, expect, it } from "vitest";
import type { StopPlaceResult, StopSegment } from "@/types/contracts";
import {
  applyPlaceClusterNames,
  clusterStopPlaces,
  formatPlacePillLabel,
  nextPlaceVisitId,
} from "./stopClusters";

function stop(
  id: string,
  lat: number,
  lon: number,
  arriveTst: number,
  dwellMin: number,
): StopSegment {
  return {
    kind: "stop",
    id,
    lat,
    lon,
    arriveTst,
    leaveTst: arriveTst + dwellMin * 60,
  };
}

function place(
  name: string,
  extra: Partial<StopPlaceResult> = {},
): StopPlaceResult {
  return {
    name,
    category: "place",
    categoryLabel: "Place",
    address: null,
    nearby: [],
    source: "cache",
    confidence: "high",
    ...extra,
  };
}

// About 40 m north.
const M40 = 40 / 111_320;

describe("clusterStopPlaces", () => {
  it("gives nearby visits of one spot the same name and one pin", () => {
    const a = stop("a", 40.7, -73.9, 1_000, 10);
    const b = stop("b", 40.7 + M40, -73.9, 5_000, 20);
    const places = {
      a: place("Corner Station", { category: "transit" }),
      b: place("Corner Building", { category: "residential" }),
    };
    const clusters = clusterStopPlaces([a, b], places);
    expect(clusters).toHaveLength(1);
    expect(clusters[0]!.visitCount).toBe(2);
    expect(clusters[0]!.name).toBe("Corner Building");
    expect(clusters[0]!.totalDwellS).toBe(30 * 60);
    const named = applyPlaceClusterNames([a, b], places);
    expect(named.a?.name).toBe("Corner Building");
    expect(named.b?.name).toBe("Corner Building");
  });

  it("keeps a transit name only when it is the only name", () => {
    const a = stop("a", 40.7, -73.9, 1_000, 10);
    const b = stop("b", 40.7 + M40, -73.9, 5_000, 10);
    const clusters = clusterStopPlaces([a, b], {
      a: place("Corner Station", { category: "transit" }),
      b: place("Corner Station", { category: "transit" }),
    });
    expect(clusters[0]!.name).toBe("Corner Station");
  });

  it("prefers a saved override over other names", () => {
    const a = stop("a", 40.7, -73.9, 1_000, 10);
    const b = stop("b", 40.7 + M40, -73.9, 8_000, 10);
    const places = {
      a: place("Saved Spot", { source: "override", overrideId: 4, category: "residential" }),
      b: place("Saved Spot", { source: "override", overrideId: 4, category: "residential" }),
    };
    expect(clusterStopPlaces([a, b], places)[0]!.name).toBe("Saved Spot");
  });

  it("merges visits that share one saved override even when they are farther than 100 m", () => {
    const a = stop("a", 40.7, -73.9, 1_000, 10);
    const b = stop("b", 40.7023, -73.9, 8_000, 10);
    const places = {
      a: place("Saved Spot", { source: "override", overrideId: 12 }),
      b: place("Saved Spot", { source: "override", overrideId: 12 }),
    };
    const clusters = clusterStopPlaces([a, b], places);
    expect(clusters).toHaveLength(1);
    expect(clusters[0]!.name).toBe("Saved Spot");
  });

  it("does not merge different saved overrides that are close together", () => {
    const a = stop("a", 40.7, -73.9, 1_000, 10);
    const b = stop("b", 40.7 + M40, -73.9, 8_000, 10);
    const clusters = clusterStopPlaces([a, b], {
      a: place("First Saved", { source: "override", overrideId: 1 }),
      b: place("Second Saved", { source: "override", overrideId: 2 }),
    });
    expect(clusters).toHaveLength(2);
  });

  it("does not merge two different real places that happen to be close", () => {
    const a = stop("a", 40.7, -73.9, 1_000, 60);
    const b = stop("b", 40.7 + M40 / 3, -73.9, 8_000, 60);
    const clusters = clusterStopPlaces([a, b], {
      a: place("Corner Cafe", { category: "restaurant" }),
      b: place("Corner Pawn", { category: "shopping" }),
    });
    expect(clusters).toHaveLength(2);
  });

  it("does not merge stops farther apart than 100 m when they have different names", () => {
    const a = stop("a", 40.7, -73.9, 1_000, 10);
    const b = stop("b", 40.7023, -73.9, 8_000, 10);
    const clusters = clusterStopPlaces([a, b], {
      a: place("Station Stop", { category: "transit" }),
      b: place("Office Stop", { category: "office" }),
    });
    expect(clusters).toHaveLength(2);
  });

  it("prefers Home over a nearby resolved name only when names match the anchor rule", () => {
    const a = stop("a", 40.7, -73.9, 1_000, 30);
    const b = stop("b", 40.7 + M40, -73.9, 8_000, 30);
    const clusters = clusterStopPlaces([a, b], {
      a: place("Home", { category: "home", source: "inferred" }),
      b: place("Home", { category: "home", source: "inferred" }),
    });
    expect(clusters).toHaveLength(1);
    expect(clusters[0]!.name).toBe("Home");
  });
});

describe("place pill and visit stepping", () => {
  it("puts name and total time on line 1 and the date range on line 2", () => {
    const a = stop("a", 40.7, -73.9, Date.parse("2026-12-25T07:00:00Z") / 1000, 60);
    const b = stop("b", 40.7, -73.9, Date.parse("2026-12-27T07:00:00Z") / 1000, 64);
    const cluster = clusterStopPlaces([a, b], {
      a: place("Animal"),
      b: place("Animal"),
    })[0]!;
    const label = formatPlacePillLabel(cluster);
    const [line1, line2] = label.split("\n");
    expect(line1).toBe("Animal · 2h 4m · 2 visits");
    expect(line2).toBe("Dec 25–27");
  });

  it("selects the latest visit first, then steps to older visits", () => {
    const a = stop("a", 40.7, -73.9, 1_000, 10);
    const b = stop("b", 40.7, -73.9, 5_000, 10);
    const cluster = clusterStopPlaces([a, b], { a: place("Spot"), b: place("Spot") })[0]!;
    expect(nextPlaceVisitId(cluster, null, [a, b])).toBe("b");
    expect(nextPlaceVisitId(cluster, "b", [a, b])).toBe("a");
    expect(nextPlaceVisitId(cluster, "a", [a, b])).toBeNull();
  });
});
