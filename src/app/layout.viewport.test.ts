import { describe, expect, it, vi } from "vitest";

vi.mock("next/font/google", () => ({
  Inter: () => ({ variable: "--font-inter" }),
  Plus_Jakarta_Sans: () => ({ variable: "--font-plus-jakarta" }),
}));

vi.mock("@/lib/config", () => ({
  getBasePath: () => "",
}));

describe("layout viewport export", () => {
  it("locks maximum scale and disables user scaling", async () => {
    const { viewport } = await import("./layout");
    expect(viewport.maximumScale).toBe(1);
    expect(viewport.userScalable).toBe(false);
    expect(viewport.width).toBe("device-width");
    expect(viewport.initialScale).toBe(1);
    expect(viewport.viewportFit).toBe("cover");
  });
});