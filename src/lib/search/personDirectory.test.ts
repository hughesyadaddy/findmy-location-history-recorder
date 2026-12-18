import { describe, expect, it } from "vitest";
import { resolvePersonParam } from "@/lib/search/personDirectory";

const dir = [
  { key: "friend01/findmy", name: "José Müller" },
  { key: "friend02/findmy", name: "Sam Lee" },
];

describe("resolvePersonParam", () => {
  it("prefers exact device key", () => {
    expect(resolvePersonParam("friend02/findmy", dir)).toBe("friend02/findmy");
  });

  it("resolves unambiguous accent-insensitive name query", () => {
    expect(resolvePersonParam("Jose", dir)).toBe("friend01/findmy");
    expect(resolvePersonParam("Muller", dir)).toBe("friend01/findmy");
  });

  it("returns null when ambiguous or unknown", () => {
    const ambiguous = [
      { key: "a/findmy", name: "José A" },
      { key: "b/findmy", name: "Joseph B" },
    ];
    expect(resolvePersonParam("Jo", ambiguous)).toBeNull();
    expect(resolvePersonParam("ghost", dir)).toBeNull();
  });
});