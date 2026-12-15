import { parseLocationsResponse } from "@/lib/api/parseLocationsResponse";
import type { RecorderListResponse, RecorderLocation } from "@/lib/api/types";
import { apiUrl } from "@/lib/config";

export class RecorderApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "RecorderApiError";
  }
}

async function postForm<T>(
  endpoint: string,
  fields: Record<string, string>,
): Promise<T> {
  const body = new URLSearchParams(fields);
  const res = await fetch(apiUrl(endpoint), {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    cache: "no-store",
  });
  if (!res.ok) {
    throw new RecorderApiError(
      `Recorder API ${endpoint} failed: ${res.status}`,
      res.status,
    );
  }
  return res.json() as Promise<T>;
}

export interface RecorderClient {
  listUsers(): Promise<string[]>;
  fetchLast(user?: string, device?: string): Promise<RecorderLocation[]>;
  fetchLocations(params: {
    user: string;
    device: string;
    from?: string;
    to?: string;
    format?: "json" | "linestring" | "geojson";
  }): Promise<RecorderLocation[]>;
}

export const liveRecorderClient: RecorderClient = {
  async listUsers() {
    const data = await postForm<RecorderListResponse>("/api/0/list", {});
    return data.results ?? [];
  },

  async fetchLast(user?: string, device?: string) {
    const fields: Record<string, string> = {};
    if (user) fields.user = user;
    if (device) fields.device = device;
    return postForm<RecorderLocation[]>("/api/0/last", fields);
  },

  async fetchLocations({ user, device, from, to, format = "json" }) {
    const fields: Record<string, string> = {
      user,
      device,
      format,
    };
    if (from) fields.from = from;
    if (to) fields.to = to;
    const data = await postForm<unknown>("/api/0/locations", fields);
    return parseLocationsResponse(data, { user, device });
  },
};