import { describe, expect, it } from "vitest";
import {
  EMPTY_URL_STATE,
  mergeUrlState,
  parseUrlSearch,
  serializeUrlState,
  validateAppUrlState,
} from "@/lib/urlState";

describe("urlState", () => {
  it("round-trips person, history and selection", () => {
    const state = {
      p: "friend01/findmy",
      h: "yesterday" as const,
      s: "s-0-0",
      mock: true,
    };
    const qs = serializeUrlState(state);
    expect(qs).toContain("p=friend01%2Ffindmy");
    expect(qs).toContain("h=yesterday");
    expect(qs).toContain("s=s-0-0");
    expect(qs).toContain("mock=1");
    expect(parseUrlSearch(`?${qs}`)).toEqual(state);
  });

  it("omits defaults in serialize output", () => {
    expect(serializeUrlState(EMPTY_URL_STATE)).toBe("");
    expect(serializeUrlState({ ...EMPTY_URL_STATE, p: "a/b" })).toBe(
      "p=a%2Fb",
    );
  });

  it("parses custom day and span safely", () => {
    expect(parseUrlSearch("?h=2026-12-14").h).toEqual({ day: "2026-12-14" });
    expect(parseUrlSearch("?h=2026-12-01~2026-12-14").h).toEqual({
      span: { from: "2026-12-01", to: "2026-12-14" },
    });
    expect(parseUrlSearch("?h=not-a-date").h).toBeNull();
    expect(parseUrlSearch("?h=bogus~also").h).toBeNull();
  });

  it("drops s without h and invalid preset h", () => {
    expect(parseUrlSearch("?s=stop-1").s).toBeNull();
    expect(parseUrlSearch("?p=x&h=weekly").h).toBeNull();
  });

  it("unknown person falls back to overview", () => {
    const parsed = parseUrlSearch("?p=ghost&h=today&s=x");
    const dir = [{ key: "friend01/findmy", name: "Alex Kim" }];
    const validated = validateAppUrlState(parsed, dir);
    expect(validated.p).toBeNull();
    expect(validated.h).toBeNull();
    expect(validated.s).toBeNull();
  });

  it("resolves p by display name when key is absent", () => {
    const dir = [
      { key: "friend01/findmy", name: "José Garcia" },
      { key: "friend02/findmy", name: "Sam Lee" },
    ];
    const validated = validateAppUrlState(parseUrlSearch("?p=Jose"), dir);
    expect(validated.p).toBe("friend01/findmy");
  });

  it("merge clears history when person cleared", () => {
    const prev = {
      p: "a/b",
      h: "today" as const,
      s: "t-1",
      mock: false,
    };
    expect(mergeUrlState(prev, { p: null })).toEqual(EMPTY_URL_STATE);
  });
});