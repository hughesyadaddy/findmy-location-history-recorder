import { describe, expect, it, vi } from "vitest";
import {
  AuthExpiredError,
  getAuthUrls,
  notifyAuthExpired,
  registerAuthExpiryListener,
  responseIndicatesAuthExpired,
} from "@/lib/api/auth";

describe("auth", () => {
  it("builds login and logout URLs", () => {
    const { loginUrl, logoutUrl } = getAuthUrls("https://tracker.example/");
    expect(logoutUrl).toContain("/auth/logout");
    expect(loginUrl).toContain("/auth/?rd=");
    expect(loginUrl).toContain(encodeURIComponent("https://tracker.example/"));
  });

  it("detects 401/403 and auth redirects", () => {
    const base = "https://host/api/0/list";
    const r401 = new Response("", { status: 401 });
    expect(responseIndicatesAuthExpired(r401, base)).toBe(true);

    const r403 = new Response("", { status: 403 });
    expect(responseIndicatesAuthExpired(r403, base)).toBe(true);

    const rRedir = new Response("", {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    Object.defineProperty(rRedir, "redirected", { value: true });
    Object.defineProperty(rRedir, "url", {
      value: "https://host/auth/?rd=%2F",
    });
    expect(responseIndicatesAuthExpired(rRedir, base)).toBe(true);
  });

  it("does not treat plain-text API errors as auth expiry", () => {
    const r416 = new Response("user and device are required", {
      status: 416,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
    expect(
      responseIndicatesAuthExpired(r416, "https://h/api/0/locations"),
    ).toBe(false);
  });

  it("detects HTML responses on API paths", () => {
    const rHtml = new Response("<html>login</html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    expect(
      responseIndicatesAuthExpired(rHtml, "https://h/api/0/last"),
    ).toBe(true);
    expect(
      responseIndicatesAuthExpired(rHtml, "https://h/places-api/v1/health"),
    ).toBe(true);
  });

  it("notifies registered listeners on AuthExpiredError", () => {
    const fn = vi.fn();
    const off = registerAuthExpiryListener(fn);
    const err = new AuthExpiredError();
    notifyAuthExpired(err);
    expect(fn).toHaveBeenCalledWith(err);
    off();
  });
});