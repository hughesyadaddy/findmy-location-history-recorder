import { describe, expect, it } from "vitest";
import type { PlaceCategory } from "@/types/contracts";
import {
  PLACE_CATEGORY_META,
  categoryLabelFor,
  categoryMetaFor,
} from "./categoryMeta";

describe("categoryMeta", () => {
  it("defines all 18 findmy-places categories", () => {
    expect(PLACE_CATEGORY_META).toHaveLength(18);
    const values = PLACE_CATEGORY_META.map((m) => m.value);
    const expected: PlaceCategory[] = [
      "home",
      "work",
      "gym",
      "church",
      "grocery",
      "restaurant",
      "cafe",
      "bar",
      "school",
      "hospital",
      "park",
      "shopping",
      "hotel",
      "transit",
      "gas",
      "office",
      "residential",
      "place",
    ];
    expect(values).toEqual(expected);
  });

  it("resolves labels and icons", () => {
    expect(categoryLabelFor("hospital")).toBe("Medical");
    expect(categoryMetaFor("cafe").Icon.displayName ?? categoryMetaFor("cafe").Icon.name).toBeTruthy();
    expect(categoryMetaFor("unknown" as PlaceCategory).value).toBe("place");
  });
});
import { inferCategoryForPlaceName } from "./categoryMeta";

describe("inferCategoryForPlaceName", () => {
  it("never inherits a bogus nearby Medical category when renamed to a personal pad", () => {
    expect(
      inferCategoryForPlaceName("Sergio's Pad ☃️", { category: "hospital", source: "geocode" }),
    ).toBe("residential");
  });

  it("falls back to neutral place icon for unknown custom names on auto-geocoded stops", () => {
    expect(
      inferCategoryForPlaceName("Secret Spot", { category: "hospital", source: "geocode" }),
    ).toBe("place");
  });

  it("infers gym/cafe/home from clear keywords", () => {
    expect(inferCategoryForPlaceName("Equinox Hudson Yards")).toBe("gym");
    expect(inferCategoryForPlaceName("Magnolia Bakery")).toBe("cafe");
    expect(inferCategoryForPlaceName("Home")).toBe("home");
  });
});
