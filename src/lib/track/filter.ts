import type { RecorderLocation } from "@/types/contracts";
import { haversineMeters } from "@/lib/geo/distance";
import {
  MAX_ACCURACY_M,
  SPIKE_OUT_MIN_M,
  SPIKE_RETURN_MAX_M,
  SPIKE_WINDOW_S,
  TELEPORT_CONFIRM_M,
  TELEPORT_JUMP_M,
  TELEPORT_SPEED_KMH,
} from "./constants";

function isValidCoord(loc: RecorderLocation): boolean {
  const { lat, lon } = loc;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
  if (lat === 0 && lon === 0) return false;
  return true;
}

function passesAccuracy(loc: RecorderLocation): boolean {
  if (loc.acc == null) return true;
  return loc.acc <= MAX_ACCURACY_M;
}

export function dropInvalidAndLowAccuracy(
  locations: RecorderLocation[],
): RecorderLocation[] {
  return locations.filter((l) => isValidCoord(l) && passesAccuracy(l));
}

/** Single-point A→B→A out-and-back spike rejection. */
export function rejectOutAndBackSpikes(
  sorted: RecorderLocation[],
): RecorderLocation[] {
  if (sorted.length < 3) return [...sorted];
  const out: RecorderLocation[] = [];
  let i = 0;
  while (i < sorted.length) {
    if (
      i + 2 < sorted.length &&
      isSpikeTriplet(sorted[i], sorted[i + 1], sorted[i + 2])
    ) {
      out.push(sorted[i]);
      i += 2;
      continue;
    }
    out.push(sorted[i]);
    i += 1;
  }
  return out;
}

function isSpikeTriplet(
  a: RecorderLocation,
  b: RecorderLocation,
  c: RecorderLocation,
): boolean {
  const dt = c.tst - a.tst;
  if (dt < 0 || dt > SPIKE_WINDOW_S) return false;
  const dAb = haversineMeters(a.lat, a.lon, b.lat, b.lon);
  const dAc = haversineMeters(a.lat, a.lon, c.lat, c.lon);
  return dAb > SPIKE_OUT_MIN_M && dAc < SPIKE_RETURN_MAX_M;
}

/** Drop single-step teleport jumps above speed threshold unless confirmed. */
export function rejectImplausibleSpeedJumps(
  sorted: RecorderLocation[],
): RecorderLocation[] {
  if (sorted.length < 2) return [...sorted];
  const speedMs = (TELEPORT_SPEED_KMH * 1000) / 3600;
  const out: RecorderLocation[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = out[out.length - 1];
    const curr = sorted[i];
    const dt = curr.tst - prev.tst;
    if (dt <= 0) continue;
    const dist = haversineMeters(prev.lat, prev.lon, curr.lat, curr.lon);
    if (dist > TELEPORT_JUMP_M) {
      const speed = dist / dt;
      if (speed > speedMs) {
        const next = sorted[i + 1];
        const confirmed =
          next != null &&
          haversineMeters(curr.lat, curr.lon, next.lat, next.lon) <
            TELEPORT_CONFIRM_M;
        if (!confirmed) continue;
      }
    }
    out.push(curr);
  }
  return out;
}

/**
 * Display-side filter pipeline (raw recorder data on NAS is never mutated).
 */
export function filterLocations(
  locations: RecorderLocation[],
): RecorderLocation[] {
  const sorted = [...locations].sort((a, b) => a.tst - b.tst);
  let step = dropInvalidAndLowAccuracy(sorted);
  step = rejectOutAndBackSpikes(step);
  step = rejectImplausibleSpeedJumps(step);
  return step;
}