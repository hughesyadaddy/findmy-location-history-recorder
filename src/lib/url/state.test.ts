import { describe, expect, it } from "vitest";
import { DEFAULT_URL_STATE, parseUrlState, serializeUrlState } from "./state";

describe("url state", () => {
  it("round-trips person, range, selection, and mock", () => {
    const state = {
      ...DEFAULT_URL_STATE,
      personId: "alex/findmy",
      range: "yesterday-today" as const,
      selectedId: "stop-1",
      mock: true,
    };
    const params = serializeUrlState(state);
    expect(params.get("p")).toBe("alex/findmy");
    expect(params.get("r")).toBe("yesterday-today");
    expect(params.get("s")).toBe("stop-1");
    expect(params.get("mock")).toBe("1");
    expect(params.get("h")).toBeNull();

    const parsed = parseUrlState(params);
    expect(parsed).toEqual(state);
  });

  it("omits default today range when person is set", () => {
    const params = serializeUrlState({
      ...DEFAULT_URL_STATE,
      personId: "alex/findmy",
      range: "today",
    });
    expect(params.get("r")).toBeNull();
    expect(parseUrlState(params).range).toBe("today");
  });

  it("includes custom from/to only for r=custom", () => {
    const params = serializeUrlState({
      ...DEFAULT_URL_STATE,
      personId: "alex/findmy",
      range: "custom",
      from: "2025-12-01",
      to: "2025-12-10",
    });
    expect(params.get("r")).toBe("custom");
    expect(params.get("from")).toBe("2025-12-01");
    expect(params.get("to")).toBe("2025-12-10");
  });

  it("maps legacy h= params to canonical ranges", () => {
    expect(parseUrlState("?p=x&h=yesterday").range).toBe("yesterday-today");
    expect(parseUrlState("?p=x&h=7d").range).toBe("7d-today");
    expect(parseUrlState("?p=x&h=today").range).toBe("today");
  });

  it("prefers r= over legacy h=", () => {
    const parsed = parseUrlState("?p=x&r=7d-today&h=yesterday");
    expect(parsed.range).toBe("7d-today");
  });

  it("drops selection when person is absent", () => {
    const parsed = parseUrlState("?s=stop-1");
    expect(parsed.personId).toBeNull();
    expect(parsed.selectedId).toBeNull();
  });
});