import { apiPostForm } from "@/lib/api/client";
import { parseLocationsResponse } from "@/lib/api/parseLocationsResponse";
import { isMockEnabled, DEVICE_NAME } from "@/lib/config";
import {
  mockFetchLastLocations,
  mockFetchLocations,
  mockFetchPeopleList,
  mockFetchPerson30DayLocations,
} from "@/lib/mock/provider";
import type { RecorderLocation } from "@/types/contracts";

interface RecorderListResponse {
  results: string[];
}

const THIRTY_DAY_CACHE_TTL_MS = 5 * 60 * 1000;

type CacheEntry = { at: number; data: RecorderLocation[] };
const thirtyDayCache = new Map<string, CacheEntry>();

function thirtyDayKey(user: string, device: string): string {
  return `${user}/${device}`;
}

/** @internal test helper */
export function clear30DayCache(): void {
  thirtyDayCache.clear();
}

export function toRecorderUtcParam(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  );
}

function mockModeEnabled(): boolean {
  return isMockEnabled();
}

/** POST /api/0/list → device keys (`username/device`). */
export async function fetchPeopleList(): Promise<string[]> {
  if (mockModeEnabled()) return mockFetchPeopleList();
  const data = await apiPostForm<RecorderListResponse>("/api/0/list", {});
  return data.results ?? [];
}

export type FetchLastOptions = {
  user?: string;
  device?: string;
};

/** POST /api/0/last — latest fix per device (defaults `device=findmy`). */
export async function fetchLastLocations(
  opts: FetchLastOptions = {},
): Promise<RecorderLocation[]> {
  if (mockModeEnabled()) return mockFetchLastLocations(opts);
  const fields: Record<string, string> = {
    device: opts.device ?? DEVICE_NAME,
  };
  if (opts.user) fields.user = opts.user;
  const data = await apiPostForm<unknown>("/api/0/last", fields);
  return parseLocationsResponse(data);
}

export type FetchLocationsParams = {
  user: string;
  device: string;
  from: string;
  to: string;
};

/** POST /api/0/locations with UTC `YYYY-MM-DDTHH:mm:ss` bounds. */
export async function fetchLocations(
  params: FetchLocationsParams,
): Promise<RecorderLocation[]> {
  if (mockModeEnabled()) {
    return mockFetchLocations(params);
  }
  const fields: Record<string, string> = {
    user: params.user,
    device: params.device,
    format: "json",
    from: params.from,
    to: params.to,
  };
  const data = await apiPostForm<unknown>("/api/0/locations", fields);
  return parseLocationsResponse(data, {
    user: params.user,
    device: params.device,
  });
}

/** Rolling 30-day history with a 5-minute in-memory cache per person. */
export async function fetchPerson30DayLocations(
  user: string,
  device: string = DEVICE_NAME,
): Promise<RecorderLocation[]> {
  const key = thirtyDayKey(user, device);
  const hit = thirtyDayCache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < THIRTY_DAY_CACHE_TTL_MS) {
    return hit.data;
  }

  const data = mockModeEnabled()
    ? await mockFetchPerson30DayLocations(user, device)
    : await fetchLocationsWindow(user, device, 30);

  thirtyDayCache.set(key, { at: now, data });
  return data;
}

async function fetchLocationsWindow(
  user: string,
  device: string,
  days: number,
): Promise<RecorderLocation[]> {
  const to = new Date();
  const from = new Date(to.getTime() - days * 86_400_000);
  return fetchLocations({
    user,
    device,
    from: toRecorderUtcParam(from),
    to: toRecorderUtcParam(to),
  });
}

export function deviceKey(user: string, device: string): string {
  return `${user}/${device}`;
}

export function parseDeviceKey(key: string): { user: string; device: string } {
  const [user, device] = key.split("/");
  return { user: user ?? "", device: device ?? "" };
}

export function displayName(loc: RecorderLocation): string {
  return loc.name?.trim() || loc.username;
}