import type { HotspotCluster } from "@/types/contracts";

const R = 6371000;

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function hotspotForStop(
  lat: number,
  lon: number,
  hotspots: HotspotCluster[],
  maxM = 120,
): HotspotCluster | null {
  let best: HotspotCluster | null = null;
  let bestD = maxM;
  for (const h of hotspots) {
    const d = haversineMeters(lat, lon, h.lat, h.lon);
    if (d <= bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}