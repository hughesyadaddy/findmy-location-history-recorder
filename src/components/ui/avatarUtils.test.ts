import { describe, expect, it } from "vitest";
import { faceDataUrl } from "./avatarUtils";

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