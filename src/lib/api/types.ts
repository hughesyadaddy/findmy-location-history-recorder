/** OwnTracks location payload shape as returned by Recorder /api/0/last and /api/0/locations */

export interface RecorderLocation {
  tst: number;
  acc?: number;
  _type?: string;
  alt?: number;
  lon: number;
  lat: number;
  vac?: number;
  vel?: number;
  cog?: number;
  tid?: string;
  batt?: number;
  username: string;
  device: string;
  topic: string;
  ghash?: string;
  isotst?: string;
  disptst?: string;
  cc?: string;
  addr?: string;
  locality?: string;
  /** Display name from owntracks/.../info retained message */
  name?: string;
  /** Base64 JPEG face from info topic */
  face?: string;
}

export interface RecorderListResponse {
  results: string[];
}

export interface DeviceKey {
  user: string;
  device: string;
}

export function deviceKey(user: string, device: string): string {
  return `${user}/${device}`;
}

export function parseDeviceKey(key: string): DeviceKey {
  const [user, device] = key.split("/");
  return { user, device };
}

export function displayName(loc: RecorderLocation): string {
  return loc.name?.trim() || loc.username;
}