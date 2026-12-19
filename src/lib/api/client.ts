import {
  authExpiredErrorFromResponse,
  notifyAuthExpired,
  responseIndicatesAuthExpired,
} from "@/lib/api/auth";
import { apiUrl } from "@/lib/config";

export { AuthExpiredError, getAuthUrls, registerAuthExpiryListener } from "@/lib/api/auth";

export type ApiFetchInit = RequestInit & {
  /** When true, skip JSON parsing and return the raw Response. */
  raw?: boolean;
};

function mergeInit(init?: ApiFetchInit): RequestInit {
  const { raw, ...rest } = init ?? {};
  void raw;
  return {
    credentials: "include",
    cache: "no-store",
    ...rest,
  };
}

/**
 * Authenticated fetch for Recorder and findmy-places APIs (Authelia cookies).
 */
export async function apiFetch(
  path: string,
  init?: ApiFetchInit,
): Promise<Response> {
  const url = apiUrl(path);
  const res = await fetch(url, mergeInit(init));
  if (responseIndicatesAuthExpired(res, url)) {
    const err = authExpiredErrorFromResponse(res, url);
    notifyAuthExpired(err);
    throw err;
  }
  return res;
}

export async function apiFetchJson<T>(
  path: string,
  init?: ApiFetchInit,
): Promise<T> {
  const url = apiUrl(path);
  const res = await apiFetch(path, init);
  const ct = res.headers.get("content-type") ?? "";
  const text = await res.text();
  if (!text.trim()) {
    if (responseIndicatesAuthExpired(res, url)) {
      const err = authExpiredErrorFromResponse(res, url, "empty-body");
      notifyAuthExpired(err);
      throw err;
    }
    if (!res.ok) {
      throw new ApiError(`Request failed (${res.status})`, res.status);
    }
    return {} as T;
  }
  if (ct.toLowerCase().includes("text/html") || text.trimStart().startsWith("<")) {
    const err = authExpiredErrorFromResponse(res, url, "html-body");
    notifyAuthExpired(err);
    throw err;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    if (responseIndicatesAuthExpired(res, url)) {
      const err = authExpiredErrorFromResponse(res, url, "invalid-json");
      notifyAuthExpired(err);
      throw err;
    }
    const snippet = text.trim().slice(0, 240);
    throw new ApiError(
      snippet || `Invalid response (${res.status})`,
      res.status,
    );
  }
}

export async function apiPostForm<T>(
  path: string,
  fields: Record<string, string> = {},
): Promise<T> {
  const body = new URLSearchParams(fields);
  return apiFetchJson<T>(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function assertOk(res: Response, label: string): Promise<Response> {
  if (!res.ok) {
    throw new ApiError(`${label} failed: ${res.status}`, res.status);
  }
  return res;
}