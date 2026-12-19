import { describe, expect, it } from "vitest";
import type { RecorderLocation } from "@/types/contracts";
import {
  mergeLastRowsPreservingFace,
  mergeLiveLocations,
} from "@/lib/live/locationMerge";

const base = (tst: number, face?: string): RecorderLocation => ({
  _type: "location",
  tst,
  lat: 47.6,
  lon: -122.3,
  username: "friend01",
  device: "phone",
  topic: "t",
  face,
});

describe("mergeLiveLocations", () => {
  it("appends a new ping into today history sorted by tst", () => {
    const history = [base(100), base(200)];
    const next = mergeLiveLocations(
      history,
      [base(250, "abc")],
      "friend01",
      "phone",
    );
    expect(next.map((p) => p.tst)).toEqual([100, 200, 250]);
    expect(next[2]?.face).toBe("abc");
  });

  it("preserves face when a websocket tick omits face", () => {
    const history = [base(100, "keep-me")];
    const noFace = { ...base(150) };
    delete noFace.face;
    const merged = mergeLiveLocations(
      history,
      [noFace as RecorderLocation],
      "friend01",
      "phone",
    );
    expect(merged).toHaveLength(2);
    expect(merged[1]?.face).toBeUndefined();
    const history2 = [base(100, "keep-me"), base(150, "keep-me")];
    const wsTick = { ...base(150), lat: 47.61 };
    delete wsTick.face;
    const merged2 = mergeLiveLocations(
      history2,
      [wsTick],
      "friend01",
      "phone",
    );
    expect(merged2[1]?.face).toBe("keep-me");
    expect(merged2[1]?.lat).toBe(47.61);
  });
});

describe("mergeLastRowsPreservingFace", () => {
  it("keeps cached face across last-location updates", () => {
    const prev = [base(90, "cached-face")];
    const tick = { ...base(100), lat: 47.7 };
    delete tick.face;
    const out = mergeLastRowsPreservingFace(prev, [tick]);
    expect(out[0]?.face).toBe("cached-face");
    expect(out[0]?.lat).toBe(47.7);
  });
});