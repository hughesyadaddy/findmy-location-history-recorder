import { describe, expect, it } from "vitest";
import type { PersonSummary } from "@/types/contracts";
import { filterPeople, normalizeSearchText } from "./peopleSearch";

const people: PersonSummary[] = [
  {
    key: "u1/d1",
    username: "u1",
    device: "d1",
    displayName: "José Müller",
    last: null,
  },
  {
    key: "u2/d2",
    username: "u2",
    device: "d2",
    displayName: "Renée Adams",
    last: null,
  },
  {
    key: "u3/d3",
    username: "bob",
    device: "phone",
    displayName: "Bob Smith",
    last: null,
  },
];

describe("normalizeSearchText", () => {
  it("strips diacritics and lowercases", () => {
    expect(normalizeSearchText("  José  ")).toBe("jose");
    expect(normalizeSearchText("Renée")).toBe("renee");
    expect(normalizeSearchText("Müller")).toBe("muller");
  });
});

describe("filterPeople", () => {
  it("matches José when querying Jose (accent-insensitive)", () => {
    const matches = filterPeople(people, "Jose");
    expect(matches[0]?.displayName).toBe("José Müller");
  });

  it("ranks prefix matches above substring matches", () => {
    const list: PersonSummary[] = [
      {
        key: "a/a",
        username: "aa",
        device: "x",
        displayName: "Maria Jose",
        last: null,
      },
      {
        key: "b/b",
        username: "b",
        device: "x",
        displayName: "Josefin",
        last: null,
      },
    ];
    const matches = filterPeople(list, "jose");
    expect(matches[0]?.displayName).toBe("Josefin");
    expect(matches[1]?.displayName).toBe("Maria Jose");
  });

  it("matches Muller to Müller", () => {
    const matches = filterPeople(people, "Muller");
    expect(matches.map((p) => p.displayName)).toContain("José Müller");
  });
});