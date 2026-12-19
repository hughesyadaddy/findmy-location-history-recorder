const EARTH_RADIUS_M = 6_371_000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Great-circle distance between two WGS84 points in meters. */
export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δφ = toRad(lat2 - lat1);
  const Δλ = toRad(lon2 - lon1);
  const a =
    Math.sin(Δφ / 2) ** 2 +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/** Initial bearing from point 1 to point 2 in degrees [0, 360). */
export function bearingDegrees(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δλ = toRad(lon2 - lon1);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x =
    Math.cos(φ1) * Math.sin(φ2) -
    Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export interface WeightedPoint {
  lat: number;
  lon: number;
  /** Horizontal accuracy in meters; lower is better. */
  acc?: number;
}

/** Arithmetic centroid, or accuracy-weighted centroid when `acc` is present. */
export function weightedCentroid(points: WeightedPoint[]): {
  lat: number;
  lon: number;
} {
  if (points.length === 0) {
    return { lat: 0, lon: 0 };
  }
  let wSum = 0;
  let latSum = 0;
  let lonSum = 0;
  for (const p of points) {
    const w =
      p.acc != null && p.acc > 0
        ? 1 / Math.max(p.acc, 5)
        : 1;
    wSum += w;
    latSum += p.lat * w;
    lonSum += p.lon * w;
  }
  if (wSum === 0) {
    return { lat: points[0].lat, lon: points[0].lon };
  }
  return { lat: latSum / wSum, lon: lonSum / wSum };
}

export interface LatLon {
  lat: number;
  lon: number;
}

/** Axis-aligned bounding box for a set of coordinates. */
export function boundingBox(points: LatLon[]): {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
} | null {
  if (points.length === 0) return null;
  let minLat = points[0].lat;
  let maxLat = points[0].lat;
  let minLon = points[0].lon;
  let maxLon = points[0].lon;
  for (const p of points) {
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    minLon = Math.min(minLon, p.lon);
    maxLon = Math.max(maxLon, p.lon);
  }
  return { minLat, minLon, maxLat, maxLon };
}

function perpendicularDistanceM(
  lat: number,
  lon: number,
  latA: number,
  lonA: number,
  latB: number,
  lonB: number,
): number {
  const ab = haversineMeters(latA, lonA, latB, lonB);
  if (ab < 1e-6) {
    return haversineMeters(lat, lon, latA, lonA);
  }
  const θ13 = toRad(bearingDegrees(latA, lonA, lat, lon));
  const θ12 = toRad(bearingDegrees(latA, lonA, latB, lonB));
  const d13 = haversineMeters(latA, lonA, lat, lon);
  return Math.abs(Math.asin(Math.sin(d13 / EARTH_RADIUS_M) * Math.sin(θ13 - θ12))) *
    EARTH_RADIUS_M;
}

/**
 * Douglas–Peucker simplification with tolerance in meters (tight for smooth travel lines).
 */
export function douglasPeucker(
  points: LatLon[],
  toleranceM: number,
): LatLon[] {
  if (points.length <= 2) return [...points];
  const first = points[0];
  const last = points[points.length - 1];
  let maxDist = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistanceM(
      points[i].lat,
      points[i].lon,
      first.lat,
      first.lon,
      last.lat,
      last.lon,
    );
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > toleranceM) {
    const left = douglasPeucker(points.slice(0, index + 1), toleranceM);
    const right = douglasPeucker(points.slice(index), toleranceM);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/** Sum of haversine segment lengths along a path. */
export function pathLengthM(points: LatLon[]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineMeters(
      points[i - 1].lat,
      points[i - 1].lon,
      points[i].lat,
      points[i].lon,
    );
  }
  return total;
}