import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiFetchJson,
  ApiError,
  AuthExpiredError,
  registerAuthExpiryListener,
} from "@/lib/api/client";

describe("api client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("throws AuthExpiredError on 401 JSON attempt", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response('{"error":"unauthorized"}', {
            status: 401,
            headers: { "content-type": "application/json" },
          }),
        ),
      ),
    );
    const listener = vi.fn();
    const off = registerAuthExpiryListener(listener);
    await expect(apiFetchJson("/api/0/list")).rejects.toBeInstanceOf(
      AuthExpiredError,
    );
    expect(listener).toHaveBeenCalled();
    off();
  });

  it("throws ApiError on 416 plain text, not AuthExpiredError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response("user and device are required", {
            status: 416,
            headers: { "content-type": "text/plain; charset=utf-8" },
          }),
        ),
      ),
    );
    const listener = vi.fn();
    const off = registerAuthExpiryListener(listener);
    await expect(apiFetchJson("/api/0/locations")).rejects.toBeInstanceOf(
      ApiError,
    );
    await expect(apiFetchJson("/api/0/locations")).rejects.not.toBeInstanceOf(
      AuthExpiredError,
    );
    expect(listener).not.toHaveBeenCalled();
    off();
  });

  it("throws AuthExpiredError when HTML is returned for API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response("<!DOCTYPE html><title>Authelia</title>", {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
        ),
      ),
    );
    await expect(apiFetchJson("/api/0/last")).rejects.toBeInstanceOf(
      AuthExpiredError,
    );
  });
});