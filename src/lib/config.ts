export function getBasePath(): string {
  if (typeof process !== "undefined" && process.env.NEXT_PUBLIC_BASE_PATH) {
    return process.env.NEXT_PUBLIC_BASE_PATH.replace(/\/$/, "");
  }
  return "";
}

export function apiUrl(path: string): string {
  const base = getBasePath();
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${base}${p}`;
}

export function isMockEnabled(searchParams?: URLSearchParams): boolean {
  if (typeof window !== "undefined") {
    const sp =
      searchParams ?? new URLSearchParams(window.location.search);
    if (sp.get("mock") === "1") return true;
  }
  return process.env.NEXT_PUBLIC_USE_MOCK === "1";
}

export const POLL_INTERVAL_MS = 60_000;
export const WS_PATH = "/ws/last";
export const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";
export const DEVICE_NAME = "findmy";