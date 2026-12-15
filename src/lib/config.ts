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
  if (process.env.NEXT_PUBLIC_USE_MOCK === "1") return true;
  if (typeof window !== "undefined") {
    const sp =
      searchParams ?? new URLSearchParams(window.location.search);
    if (sp.get("mock") === "1") return true;
  }
  return false;
}

/** Client-first mock flag (query param works without a rebuild). */
export function detectMockMode(): boolean {
  if (typeof window !== "undefined") return isMockEnabled();
  return process.env.NEXT_PUBLIC_USE_MOCK === "1";
}

export const POLL_INTERVAL_MS = 60_000;
export const WS_PATH = "/ws/last";
export const MAP_STYLE_LIGHT =
  "https://tiles.openfreemap.org/styles/liberty";
export const MAP_STYLE_DARK = "https://tiles.openfreemap.org/styles/dark";
export const MAP_STYLE = MAP_STYLE_LIGHT;

export function mapStyleForColorScheme(dark: boolean): string {
  return dark ? MAP_STYLE_DARK : MAP_STYLE_LIGHT;
}
export const DEVICE_NAME = "findmy";