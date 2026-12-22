import { describe, expect, it } from "vitest";
import { faceDataUrl, initialsFromName } from "./avatarUtils";

describe("faceDataUrl", () => {
  it("detects PNG prefix", () => {
    expect(faceDataUrl("iVBORw0KGgo=")).toBe(
      "data:image/png;base64,iVBORw0KGgo=",
    );
  });

  it("detects JPEG prefix", () => {
    expect(faceDataUrl("/9j/4AAQ")).toBe("data:image/jpeg;base64,/9j/4AAQ");
  });

  it("passes through existing data URLs", () => {
    const url = "data:image/webp;base64,UklGR";
    expect(faceDataUrl(url)).toBe(url);
  });
});

describe("initialsFromName", () => {
  it("uses first and last token initials for multi-word names", () => {
    expect(initialsFromName("First Last")).toBe("FL");
    expect(initialsFromName("John Doe")).toBe("JD");
  });

  it("splits hyphenated and underscored usernames", () => {
    expect(initialsFromName("john-doe")).toBe("JD");
    expect(initialsFromName("jane_smith")).toBe("JS");
  });

  it("uses first two characters for a single token", () => {
    expect(initialsFromName("Madonna")).toBe("MA");
    expect(initialsFromName("jo")).toBe("JO");
  });

  it("returns ? for empty input", () => {
    expect(initialsFromName("")).toBe("?");
    expect(initialsFromName("   ")).toBe("?");
  });
});