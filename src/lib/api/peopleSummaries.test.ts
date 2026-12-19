import { describe, expect, it } from "vitest";
import {
  buildPeopleSummaries,
  parseDeviceKey,
} from "@/lib/api/recorder";
import { DEVICE_NAME } from "@/lib/config";
import type { RecorderLocation } from "@/types/contracts";

function lastRow(
  username: string,
  opts: { name?: string; face?: string } = {},
): RecorderLocation {
  return {
    tst: 1_700_000_000,
    lon: -122,
    lat: 37,
    username,
    device: DEVICE_NAME,
    topic: `owntracks/${username}/${DEVICE_NAME}`,
    name: opts.name,
    face: opts.face,
  };
}

describe("buildPeopleSummaries", () => {
  it("merges bare list usernames with last without duplicate rows", () => {
    const listKeys = ["alice-smith", "bob-jones"];
    const lastRows = [
      lastRow("alice-smith", {
        name: "Alice Smith",
        face: "iVBORfake",
      }),
      lastRow("bob-jones", {
        name: "Bob Jones",
        face: "iVBORbob",
      }),
    ];

    const rows = buildPeopleSummaries(
      ["alice-smith/findmy", "bob-jones/findmy", ...listKeys],
      lastRows,
    );

    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.key).sort()).toEqual([
      "alice-smith/findmy",
      "bob-jones/findmy",
    ]);
    const alice = rows.find((r) => r.username === "alice-smith");
    const bob = rows.find((r) => r.username === "bob-jones");
    expect(alice?.displayName).toBe("Alice Smith");
    expect(alice?.face).toBe("iVBORfake");
    expect(bob?.displayName).toBe("Bob Jones");
    expect(bob?.face).toBe("iVBORbob");
  });

  it("lists roster-only users with formatted fallback names", () => {
    const rows = buildPeopleSummaries(
      ["carol-white"],
      [],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.key).toBe("carol-white/findmy");
    expect(rows[0]?.displayName).toBe("Carol White");
    expect(rows[0]?.last).toBeNull();
  });
});

describe("parseDeviceKey", () => {
  it("defaults missing device segment to findmy", () => {
    expect(parseDeviceKey("alice-smith")).toEqual({
      user: "alice-smith",
      device: DEVICE_NAME,
    });
  });
});