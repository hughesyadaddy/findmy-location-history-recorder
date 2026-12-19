import { apiPostForm } from "@/lib/api/client";
import { parseLocationsResponse } from "@/lib/api/parseLocationsResponse";
import { isMockEnabled, DEVICE_NAME } from "@/lib/config";
import {
  mockFetchLastLocations,
  mockFetchLocations,
  mockFetchPeopleList,
  mockFetchPerson30DayLocations,
} from "@/lib/mock/provider";
import type { PersonSummary, RecorderLocation } from "@/types/contracts";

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

/** Normalize `/api/0/list` entries (bare username or `username/device`). */
export function normalizeListDeviceKey(entry: string): string {
  const trimmed = entry.trim();
  if (!trimmed) return deviceKey("", DEVICE_NAME);
  if (!trimmed.includes("/")) {
    return deviceKey(trimmed, DEVICE_NAME);
  }
  const { user, device } = parseDeviceKey(trimmed);
  return deviceKey(user, device);
}

/** POST /api/0/list → device keys (`username/device`). */
export async function fetchPeopleList(): Promise<string[]> {
  if (mockModeEnabled()) return mockFetchPeopleList();
  const data = await apiPostForm<RecorderListResponse>("/api/0/list", {});
  return (data.results ?? []).map(normalizeListDeviceKey);
}

export type FetchLastOptions = {
  user?: string;
  device?: string;
};

/**
 * POST /api/0/last — latest fix per device.
 *
 * OwnTracks Recorder returns `[]` when `device` is posted without `user`, so
 * omit both fields for roster-wide fetches and filter by `device` client-side.
 */
export async function fetchLastLocations(
  opts: FetchLastOptions = {},
): Promise<RecorderLocation[]> {
  if (mockModeEnabled()) return mockFetchLastLocations(opts);
  const targetDevice = opts.device ?? DEVICE_NAME;
  const fields: Record<string, string> = {};
  if (opts.user) {
    fields.user = opts.user;
    fields.device = targetDevice;
  }
  const data = await apiPostForm<unknown>("/api/0/last", fields);
  const locations = parseLocationsResponse(data);
  return opts.user
    ? locations
    : locations.filter((loc) => loc.device === targetDevice);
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
  const slash = key.indexOf("/");
  if (slash < 0) {
    return { user: key.trim(), device: DEVICE_NAME };
  }
  const user = key.slice(0, slash);
  const device = key.slice(slash + 1).trim();
  return { user, device: device || DEVICE_NAME };
}

/** Fallback roster label when Recorder card `name` is absent. */
export function formatUsernameDisplayName(username: string): string {
  const parts = username.split(/[-_]+/).filter(Boolean);
  if (!parts.length) return username;
  return parts
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

export function displayName(loc: RecorderLocation): string {
  const cardName = loc.name?.trim();
  if (cardName) return cardName;
  return formatUsernameDisplayName(loc.username);
}

/**
 * Merge `/api/0/list` keys with `/api/0/last` rows without duplicate usernames.
 */
export function buildPeopleSummaries(
  listKeys: string[],
  lastRows: RecorderLocation[],
): PersonSummary[] {
  const lastByKey = new Map<string, RecorderLocation>();
  const usernamesFromLast = new Set<string>();
  for (const loc of lastRows) {
    if (loc.device !== DEVICE_NAME) continue;
    const key = deviceKey(loc.username, loc.device);
    lastByKey.set(key, loc);
    usernamesFromLast.add(loc.username);
  }

  const keySet = new Set<string>(lastByKey.keys());
  for (const raw of listKeys) {
    const normalized = normalizeListDeviceKey(raw);
    const { user } = parseDeviceKey(normalized);
    if (usernamesFromLast.has(user)) continue;
    keySet.add(normalized);
  }

  const summaries: PersonSummary[] = [];
  for (const key of keySet) {
    const { user, device } = parseDeviceKey(key);
    const canonicalKey = deviceKey(user, device);
    const last = lastByKey.get(canonicalKey) ?? null;
    summaries.push({
      key: canonicalKey,
      username: user,
      device,
      displayName: last ? displayName(last) : formatUsernameDisplayName(user),
      last,
      face: last?.face ?? null,
    });
  }
  return summaries.sort((a, b) => a.displayName.localeCompare(b.displayName));
}