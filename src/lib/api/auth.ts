import { apiUrl } from "@/lib/config";

/** Thrown when the Authelia session is missing or expired. */
export class AuthExpiredError extends Error {
  readonly loginUrl: string;
  readonly logoutUrl: string;

  constructor(
    message = "Session expired",
    urls?: { loginUrl: string; logoutUrl: string },
    readonly reason?: string,
  ) {
    super(message);
    this.name = "AuthExpiredError";
    const href =
      typeof window !== "undefined"
        ? window.location.href
        : "http://localhost/";
    const defaults = getAuthUrls(href);
    this.loginUrl = urls?.loginUrl ?? defaults.loginUrl;
    this.logoutUrl = urls?.logoutUrl ?? defaults.logoutUrl;
  }
}

export type AuthExpiryListener = (error: AuthExpiredError) => void;

const listeners = new Set<AuthExpiryListener>();

export function registerAuthExpiryListener(
  listener: AuthExpiryListener,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyAuthExpired(error: AuthExpiredError): void {
  for (const listener of listeners) {
    try {
      listener(error);
    } catch {
      /* listener must not break fetch path */
    }
  }
}

/** Authelia login/logout URLs for re-auth banners. */
export function getAuthUrls(currentHref?: string): {
  loginUrl: string;
  logoutUrl: string;
} {
  const href =
    currentHref ??
    (typeof window !== "undefined"
      ? window.location.href
      : "http://localhost/");
  const rd = encodeURIComponent(href);
  return {
    loginUrl: apiUrl(`/auth/?rd=${rd}`),
    logoutUrl: apiUrl("/auth/logout"),
  };
}

function isApiPath(url: string): boolean {
  return (
    url.includes("/api/0/") ||
    url.includes("/places-api/") ||
    url.endsWith("/api/0/list") ||
    url.endsWith("/api/0/last") ||
    url.endsWith("/api/0/locations")
  );
}

function redirectPointsToAuth(response: Response): boolean {
  if (!response.redirected) return false;
  try {
    const path = new URL(response.url).pathname;
    return path === "/auth" || path.startsWith("/auth/");
  } catch {
    return String(response.url).includes("/auth");
  }
}

function looksLikeAuthHtml(contentType: string | null, requestUrl: string): boolean {
  if (!isApiPath(requestUrl)) return false;
  if (!contentType) return false;
  const ct = contentType.toLowerCase();
  return ct.includes("text/html") || ct.includes("text/plain");
}

/**
 * Returns true when the response indicates an expired Authelia session.
 */
export function responseIndicatesAuthExpired(
  response: Response,
  requestUrl: string,
): boolean {
  if (response.type === "opaqueredirect") return true;
  if (response.status === 401 || response.status === 403) return true;
  if (redirectPointsToAuth(response)) return true;
  const ct = response.headers.get("content-type");
  if (looksLikeAuthHtml(ct, requestUrl)) return true;
  return false;
}

export function authExpiredErrorFromResponse(
  response: Response,
  requestUrl: string,
  reason?: string,
): AuthExpiredError {
  const urls = getAuthUrls();
  return new AuthExpiredError(
    `Authentication required (${response.status})`,
    urls,
    reason ??
      (redirectPointsToAuth(response)
        ? "redirected"
        : response.status === 401 || response.status === 403
          ? "status"
          : "html-login"),
  );
}