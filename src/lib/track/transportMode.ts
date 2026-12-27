import type {
  RecorderLocation,
  TransportInference,
  TransportMode,
  TripSegment,
} from "@/types/contracts";
import { haversineMeters, pathLengthM } from "@/lib/geo/distance";
import { WALK_MAX_GOOD_SEGMENT_KMH } from "./constants";

const METERS_PER_FOOT = 0.3048;
const METERS_PER_MILE = 1609.344;
const KMH_TO_MPH = 0.621371;

const LABEL_BY_MODE: Record<TransportMode, string> = {
  walk: "Walking",
  bike: "Cycling",
  car: "Driving",
  subway: "Subway",
  train: "Train",
  plane: "Flight",
  transit: "Transit",
};

/** Collect location fixes belonging to a trip (anchors + in-range points). */
export function collectTripPoints(
  trip: TripSegment,
  filtered: readonly RecorderLocation[],
): RecorderLocation[] {
  const byTst = new Map(filtered.map((p) => [p.tst, p]));
  const picked = new Map<number, RecorderLocation>();

  for (const tst of trip.pointTsts) {
    const p = byTst.get(tst);
    if (p) picked.set(tst, p);
  }

  for (const p of filtered) {
    if (p.tst >= trip.startTst && p.tst <= trip.endTst) {
      picked.set(p.tst, p);
    }
  }

  return [...picked.values()].sort((a, b) => a.tst - b.tst);
}

interface TripMotionMetrics {
  durationS: number;
  distanceM: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  maxGoodAccSegmentKmh: number;
  straightness: number;
  maxGapS: number;
  gapCount: number;
  pointsPerKm: number;
  degradedAccRatio: number;
  hasTunnelBlackout: boolean;
  hasSparseStraightJump: boolean;
  maxAltM: number | null;
  medianVelKmh: number | null;
}

function segmentSpeedKmh(a: RecorderLocation, b: RecorderLocation): number {
  const dt = b.tst - a.tst;
  if (dt <= 0) return 0;
  const dm = haversineMeters(a.lat, a.lon, b.lat, b.lon);
  return (dm / 1000) / (dt / 3600);
}

function isGlitchTeleport(
  speedKmh: number,
  distanceM: number,
  gapS: number,
): boolean {
  if (speedKmh >= 450) return true;
  if (speedKmh >= 280 && distanceM < 800 && gapS < 120) return true;
  if (speedKmh > 160 && distanceM > 3000 && gapS < 600) return true;
  if (speedKmh > 120 && distanceM > 8000 && gapS < 900) return true;
  return false;
}

function computeMetrics(
  trip: TripSegment,
  points: readonly RecorderLocation[],
): TripMotionMetrics {
  const durationS = Math.max(
    1,
    trip.durationS ?? trip.endTst - trip.startTst,
  );
  const distanceM = Math.max(0, trip.distanceM);

  const avgSpeedKmh =
    distanceM > 0 ? (distanceM / 1000) / (durationS / 3600) : 0;

  let maxSpeedKmh = 0;
  let maxGoodAccSegmentKmh = 0;
  let maxGapS = 0;
  let gapCount = 0;
  let degradedAccSamples = 0;
  let accSamples = 0;
  let hasTunnelBlackout = false;
  let hasSparseStraightJump = false;

  const alts: number[] = [];
  const vels: number[] = [];

  if (points.length >= 2) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const gapS = b.tst - a.tst;
      const segM = haversineMeters(a.lat, a.lon, b.lat, b.lon);
      const segSpeed = segmentSpeedKmh(a, b);
      const accA = a.acc;
      const accB = b.acc;

      if (!isGlitchTeleport(segSpeed, segM, gapS)) {
        maxSpeedKmh = Math.max(maxSpeedKmh, segSpeed);
        const goodAcc =
          (accA == null || accA < 50) && (accB == null || accB < 50);
        if (goodAcc) {
          maxGoodAccSegmentKmh = Math.max(maxGoodAccSegmentKmh, segSpeed);
        }
      }

      if (gapS > maxGapS) maxGapS = gapS;
      const degradedSegment =
        (accA != null && accA >= 50) || (accB != null && accB >= 50);

      if (gapS >= 4 * 60 && segM >= 700 && degradedSegment) {
        hasTunnelBlackout = true;
        gapCount += 1;
      } else if (gapS >= 8 * 60 && segM >= 500 && degradedSegment) {
        hasTunnelBlackout = true;
        gapCount += 1;
      } else if (gapS >= 12 * 60 && segM >= 400) {
        gapCount += 1;
      } else if (gapS >= 10 * 60 && segM >= 400) {
        gapCount += 1;
      }

      for (const p of [a, b]) {
        if (p.acc != null) {
          accSamples += 1;
          if (p.acc >= 50) degradedAccSamples += 1;
        }
        if (p.alt != null && Number.isFinite(p.alt)) alts.push(p.alt);
        if (p.vel != null && Number.isFinite(p.vel)) vels.push(p.vel * 3.6);
      }
    }

    if (points.length <= 4 && distanceM >= 1500 && maxGapS >= 8 * 60) {
      const direct = haversineMeters(
        points[0].lat,
        points[0].lon,
        points[points.length - 1].lat,
        points[points.length - 1].lon,
      );
      const path = pathLengthM(points.map((p) => ({ lat: p.lat, lon: p.lon })));
      if (path > 0 && direct / path >= 0.82) {
        hasSparseStraightJump = true;
      }
    }
  }
  if (maxSpeedKmh === 0) {
    maxSpeedKmh = avgSpeedKmh;
  }

  if (points.length === 1) {
    const p = points[0];
    if (p.acc != null && p.acc >= 50) {
      accSamples = 1;
      degradedAccSamples = 1;
    }
    if (p.alt != null) alts.push(p.alt);
    if (p.vel != null) vels.push(p.vel * 3.6);
  }

  const pathCoords = points.map((p) => ({ lat: p.lat, lon: p.lon }));
  const pathM =
    points.length >= 2 ? pathLengthM(pathCoords) : distanceM || 0;
  const directM =
    points.length >= 2
      ? haversineMeters(
          points[0].lat,
          points[0].lon,
          points[points.length - 1].lat,
          points[points.length - 1].lon,
        )
      : distanceM;

  const straightness =
    pathM > 0 ? Math.min(1, directM / pathM) : distanceM > 0 ? 1 : 0;

  const distKm = distanceM / 1000;
  const pointsPerKm = distKm > 0 ? points.length / distKm : points.length;

  const degradedAccRatio =
    accSamples > 0 ? degradedAccSamples / accSamples : 0;

  const maxAltM = alts.length ? Math.max(...alts) : null;
  const medianVelKmh =
    vels.length > 0
      ? vels.slice().sort((x, y) => x - y)[Math.floor(vels.length / 2)]!
      : null;

  return {
    durationS,
    distanceM,
    avgSpeedKmh,
    maxSpeedKmh,
    maxGoodAccSegmentKmh,
    straightness,
    maxGapS,
    gapCount,
    pointsPerKm,
    degradedAccRatio,
    hasTunnelBlackout,
    hasSparseStraightJump,
    maxAltM,
    medianVelKmh,
  };
}

function result(
  mode: TransportMode,
  confidence: TransportInference["confidence"],
  metrics: TripMotionMetrics,
  reason: string,
): TransportInference {
  return {
    mode,
    label: LABEL_BY_MODE[mode],
    confidence,
    avgSpeedKmh: Math.round(metrics.avgSpeedKmh * 10) / 10,
    maxSpeedKmh: Math.round(metrics.maxSpeedKmh * 10) / 10,
    reason,
  };
}

function mphSnippet(kmh: number): string {
  return formatTripSpeedMph(kmh);
}

function subwaySignature(
  metrics: TripMotionMetrics,
  suppressHeuristic?: boolean,
): boolean {
  if (suppressHeuristic) return false;
  const { distanceM, avgSpeedKmh, maxSpeedKmh } = metrics;
  if (distanceM < 800 || distanceM > 35_000) return false;
  if (avgSpeedKmh < 8 || avgSpeedKmh > 58) return false;
  if (maxSpeedKmh > 75 && metrics.straightness < 0.65) return false;

  const transitSignal =
    metrics.hasTunnelBlackout ||
    metrics.hasSparseStraightJump ||
    metrics.degradedAccRatio >= 0.45 ||
    (metrics.maxGapS >= 12 * 60 && distanceM >= 2000) ||
    (metrics.gapCount >= 1 && metrics.pointsPerKm < 1.2);

  return transitSignal;
}

function surfaceGpsSteady(metrics: TripMotionMetrics): boolean {
  return (
    metrics.degradedAccRatio < 0.35 &&
    metrics.pointsPerKm >= 0.75 &&
    !metrics.hasTunnelBlackout &&
    metrics.maxGapS < 12 * 60
  );
}

/**
 * Deterministic transport mode from trip distance, speeds, gaps, and accuracy.
 */
export interface InferTransportModeOptions {
  /** When true, never kinematically classify as subway (NYC uses geo-local matcher). */
  suppressSubwayHeuristic?: boolean;
}

export function inferTransportMode(
  trip: TripSegment,
  tripPoints: readonly RecorderLocation[],
  options?: InferTransportModeOptions,
): TransportInference {
  const metrics = computeMetrics(trip, tripPoints);
  const {
    avgSpeedKmh,
    maxSpeedKmh,
    distanceM,
    straightness,
    maxAltM,
    medianVelKmh,
  } = metrics;

  const effectiveAvg =
    medianVelKmh != null && medianVelKmh > 0
      ? (avgSpeedKmh + medianVelKmh) / 2
      : avgSpeedKmh;

  const tooFastForWalk =
    maxSpeedKmh > WALK_MAX_GOOD_SEGMENT_KMH ||
    metrics.maxGoodAccSegmentKmh > WALK_MAX_GOOD_SEGMENT_KMH;

  if (
    avgSpeedKmh >= 180 ||
    (distanceM >= 150_000 && avgSpeedKmh >= 140) ||
    (maxAltM != null && maxAltM >= 1000 && effectiveAvg >= 120)
  ) {
    const altBit =
      maxAltM != null && maxAltM >= 1000
        ? ` · ${Math.round(maxAltM)} m altitude`
        : "";
    return result(
      "plane",
      "high",
      metrics,
      `Sustained high speed${altBit} · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  const trainLike =
    distanceM >= 10_000 &&
    straightness >= 0.7 &&
    ((avgSpeedKmh >= 65 && avgSpeedKmh <= 220) || maxSpeedKmh >= 85);

  if (trainLike && !subwaySignature(metrics, options?.suppressSubwayHeuristic)) {
    return result(
      "train",
      straightness >= 0.8 ? "high" : "medium",
      metrics,
      `Straight corridor · ${formatTripDistance(distanceM)} · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  if (subwaySignature(metrics, options?.suppressSubwayHeuristic)) {
    // Kinematics must never emit subway — only verified track matchers may.
    const gapMin = Math.round(metrics.maxGapS / 60);
    const gapBit = gapMin >= 4 ? ` · ${gapMin} min gap` : "";
    const roadishUrban =
      effectiveAvg >= 15 ||
      maxSpeedKmh >= 22 ||
      (surfaceGpsSteady(metrics) && effectiveAvg > 12 && distanceM >= 2500);
    if (roadishUrban) {
      return result(
        "car",
        "medium",
        metrics,
        `Urban road speeds${gapBit} · ${mphSnippet(avgSpeedKmh)} avg`,
      );
    }
    return result(
      "transit",
      "low",
      metrics,
      `Stop-start transit pattern${gapBit} · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  if (
    distanceM < 300 &&
    effectiveAvg <= 11 &&
    maxSpeedKmh <= 20
  ) {
    return result(
      "walk",
      "high",
      metrics,
      `Short hop · ${formatTripDistance(distanceM)} · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  if (
    !tooFastForWalk &&
    distanceM < 500 &&
    effectiveAvg <= 10 &&
    maxSpeedKmh <= 15
  ) {
    return result(
      "walk",
      "high",
      metrics,
      `Short hop · ${formatTripDistance(distanceM)} · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  if (!tooFastForWalk && effectiveAvg <= 8.5 && maxSpeedKmh <= 13) {
    return result(
      "walk",
      "high",
      metrics,
      `Slow pace · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  if (
    distanceM < 1600 &&
    effectiveAvg <= 6.5 &&
    maxSpeedKmh <= 22
  ) {
    return result(
      "walk",
      "medium",
      metrics,
      `Walking pace · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  if (
    tooFastForWalk &&
    effectiveAvg < 9 &&
    maxSpeedKmh > WALK_MAX_GOOD_SEGMENT_KMH
  ) {
    if (maxSpeedKmh >= 25) {
      return result(
        "car",
        "low",
        metrics,
        `Mixed road movement · peak ${mphSnippet(maxSpeedKmh)}`,
      );
    }
    return result(
      "transit",
      "low",
      metrics,
      `Mixed urban movement · peak ${mphSnippet(maxSpeedKmh)}`,
    );
  }

  const urbanDriving =
    surfaceGpsSteady(metrics) &&
    distanceM >= 2500 &&
    metrics.pointsPerKm >= 1.1 &&
    effectiveAvg >= 11 &&
    effectiveAvg <= 80 &&
    (maxSpeedKmh >= 22 || distanceM >= 4000 || metrics.straightness < 0.86);

  if (urbanDriving) {
    return result(
      "car",
      "high",
      metrics,
      `Steady road GPS · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  // Do not guess Cycling from slow city speeds (9-24 km/h is normal urban traffic).
  // Cycling is only emitted when dots follow a dedicated off-road bike path / greenway.
  if (
    effectiveAvg >= 9 &&
    surfaceGpsSteady(metrics) &&
    distanceM >= 600
  ) {
    return result(
      "car",
      metrics.pointsPerKm >= 1.0 ? "high" : "medium",
      metrics,
      `Road speeds · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  const highwayCar =
    avgSpeedKmh >= 65 && straightness < 0.72 && !trainLike;

  const drivingLike =
    (effectiveAvg >= 15 && effectiveAvg <= 135) ||
    highwayCar ||
    (maxSpeedKmh >= 45 && surfaceGpsSteady(metrics));

  if (drivingLike && surfaceGpsSteady(metrics) && effectiveAvg > 24) {
    const label =
      avgSpeedKmh >= 65 ? "Highway speeds" : "Steady road GPS";
    return result(
      "car",
      highwayCar || metrics.pointsPerKm >= 1.5 ? "high" : "medium",
      metrics,
      `${label} · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  if (
    effectiveAvg >= 15 &&
    effectiveAvg <= 135 &&
    !subwaySignature(metrics, options?.suppressSubwayHeuristic) &&
    effectiveAvg > 24
  ) {
    return result(
      "car",
      "medium",
      metrics,
      `Road speeds · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  if (
    effectiveAvg >= 15 &&
    effectiveAvg <= 135 &&
    surfaceGpsSteady(metrics) &&
    !subwaySignature(metrics, options?.suppressSubwayHeuristic)
  ) {
    return result(
      "car",
      "medium",
      metrics,
      `Road speeds · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  if (
    distanceM >= 800 &&
    effectiveAvg >= 12 &&
    effectiveAvg <= 55 &&
    (metrics.gapCount > 0 || metrics.degradedAccRatio >= 0.3)
  ) {
    return result(
      "transit",
      "low",
      metrics,
      `Stop-start transit pattern · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  if (effectiveAvg < 9 && !tooFastForWalk) {
    return result(
      "walk",
      "low",
      metrics,
      `Low speed · ${mphSnippet(avgSpeedKmh)} avg`,
    );
  }

  return result(
    "transit",
    "low",
    metrics,
    `Ambiguous urban movement · ${mphSnippet(avgSpeedKmh)} avg`,
  );
}

/** US-friendly distance for trip labels. */
export function formatTripDistance(meters: number): string {
  const m = Math.max(0, meters);
  if (m < 300) {
    const feet = Math.round(m / METERS_PER_FOOT);
    return `${feet} ft`;
  }
  const miles = m / METERS_PER_MILE;
  if (miles < 10) {
    const rounded = Math.round(miles * 10) / 10;
    return `${rounded} mi`;
  }
  return `${Math.round(miles)} mi`;
}

export function formatTripSpeedMph(kmh: number): string {
  const mph = Math.max(0, kmh) * KMH_TO_MPH;
  if (mph < 10) {
    return `${Math.round(mph)} mph`;
  }
  return `${Math.round(mph)} mph`;
}

export function enrichTripsWithTransport(
  trips: TripSegment[],
  filtered: readonly RecorderLocation[],
): TripSegment[] {
  return trips.map((trip) => {
    const tripPoints = collectTripPoints(trip, filtered);
    const durationS = Math.max(1, trip.endTst - trip.startTst);
    const transport = inferTransportMode(
      { ...trip, durationS },
      tripPoints,
    );
    return { ...trip, durationS, transport };
  });
}