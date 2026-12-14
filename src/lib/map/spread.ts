import type { RecorderLocation } from "@/lib/api/types";

export interface SpreadLocation extends RecorderLocation {
  displayLat: number;
  displayLon: number;
}

function bucketKey(lat: number, lon: number): string {
  return `${lat.toFixed(4)}:${lon.toFixed(4)}`;
}

function offsetMeters(
  lat: number,
  lon: number,
  metersEast: number,
  metersNorth: number,
): { lat: number; lon: number } {
  const dLat = metersNorth / 111_320;
  const dLon = metersEast / (111_320 * Math.cos((lat * Math.PI) / 180));
  return { lat: lat + dLat, lon: lon + dLon };
}

/** Fan out people sharing the same coordinates for visibility. */
export function spreadCoincident(locations: RecorderLocation[]): SpreadLocation[] {
  const groups = new Map<string, RecorderLocation[]>();
  for (const loc of locations) {
    const key = bucketKey(loc.lat, loc.lon);
    const list = groups.get(key) ?? [];
    list.push(loc);
    groups.set(key, list);
  }

  const result: SpreadLocation[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      result.push({
        ...group[0],
        displayLat: group[0].lat,
        displayLon: group[0].lon,
      });
      continue;
    }
    const radius = 12 + group.length * 3;
    group.forEach((loc, i) => {
      const angle = (2 * Math.PI * i) / group.length;
      const { lat, lon } = offsetMeters(
        loc.lat,
        loc.lon,
        Math.cos(angle) * radius,
        Math.sin(angle) * radius,
      );
      result.push({ ...loc, displayLat: lat, displayLon: lon });
    });
  }
  return result;
}