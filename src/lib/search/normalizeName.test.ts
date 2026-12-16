import { describe, expect, it } from "vitest";
import { nameMatchesQuery, normalizeForSearch } from "@/lib/search/normalizeName";

describe("normalizeForSearch", () => {
  it("strips combining marks and lowercases", () => {
    expect(normalizeForSearch("José")).toBe("jose");
    expect(normalizeForSearch("  Andrés   M.  ")).toBe("andres m.");
  });

  it("folds letters that do not decompose with NFD", () => {
    expect(normalizeForSearch("Zoë")).toBe("zoe");
    expect(normalizeForSearch("Straße")).toBe("strasse");
  });
});

describe("nameMatchesQuery", () => {
  it("matches plain query against accented names", () => {
    expect(nameMatchesQuery("José Garcia", "Jose")).toBe(true);
    expect(nameMatchesQuery("Andrés Vega", "Andres")).toBe(true);
    expect(nameMatchesQuery("Zoë Bell", "Zoe")).toBe(true);
  });

  it("matches accented uppercase query", () => {
    expect(nameMatchesQuery("José", "JOSÉ")).toBe(true);
  });

  it("matches a word prefix in a multi-word name", () => {
    expect(nameMatchesQuery("Maria José Lopez", "jos")).toBe(true);
    expect(nameMatchesQuery("Maria José Lopez", "lope")).toBe(true);
  });

  it("returns false when there is no match", () => {
    expect(nameMatchesQuery("José", "Joseph")).toBe(false);
    expect(nameMatchesQuery("Andrés", "Andrew")).toBe(false);
  });
});