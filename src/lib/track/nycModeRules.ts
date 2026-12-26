/**
 * NYC GPS/GIS travel-mode classifier ported from:
 *   Gong, Chen, Bialostozky & Lawson (2012), "A GPS/GIS method for travel mode
 *   detection in New York City", Computers, Environment and Urban Systems 36(2),
 *   131–139; and Bialostozky (2009), NYMTC presentation.
 *
 * Adapted for Find My's ~3–5 minute fix cadence (vs. 1–5 s survey GPS):
 * - Walk leg thresholds kept from paper: >= 60 s, max <= 10 km/h, avg <= 6 km/h.
 * - Underground gap rule rescaled from paper's (120 s, 250 m) to (360 s, 500 m)
 *   since normal Find My surface fixes are ~180–300 s apart.
 * - Hard invariant: never emit "subway" unless dots sit on verified subway track.
 */
import type {
  GapSegment,
  RecorderLocation,
  TransportInference,
  TripSegment,
} from "@/types/contracts";
import { haversineMeters, pathLengthM } from "@/lib/geo/distance";
import { matchSubwayTrip } from "./subwayMatcher";
import {
  candidateBusRoutes,
  distanceToPolylineM,
  minDistanceToSubwayTracksM,
  nearestCitibikeDocks,
  nearestCommuterStations,
  type BusRouteMeta,
  type CommuterBranch,
  type TransitPackIndex,
} from "./transitPack";
import { trimStationaryEnds } from "./sparseBikeGuard";

// --- Paper constants (Gong et al. 2012 / Bialostozky 2009) ---
/** Walk leg minimum duration (paper: >= 60 s). */
export const NYC_WALK_MIN_DURATION_S = 60;
/** Walk leg maximum step speed (paper: <= 10 km/h). */
export const NYC_WALK_MAX_SPEED_KMH = 10;
/** Walk leg maximum average speed (paper: <= 6 km/h). */
export const NYC_WALK_AVG_SPEED_KMH = 6;

/** Rescaled underground gap minimum duration (paper: 120 s -> 360 s for ~3–5 min fixes). */
export const NYC_UNDERGROUND_GAP_MIN_S = 360;
/** Rescaled underground gap minimum displacement (paper: 250 m -> 500 m). */
export const NYC_UNDERGROUND_GAP_MIN_M = 500;

/** Bus maximum speed (paper: < 55 mph = 88.5 km/h). */
export const NYC_BUS_MAX_SPEED_KMH = 88.5;
/** Bus maximum acceleration where dense fixes exist (paper: < 1.5 m/s^2). */
export const NYC_BUS_MAX_ACCEL_MPS2 = 1.5;
/** NYC local/limited bus surface average speed envelope (chosen for Find My cadence). */
const BUS_MIN_AVG_KMH = 6;
const BUS_MAX_AVG_KMH = 25;
const BUS_LOCAL_MAX_SEG_KMH = 58;
const BUS_END_PROXIMITY_M = 260;
const BUS_CORRIDOR_M = 180;
const BUS_MEAN_PERP_M = 145;
const BUS_MIN_ON_ROUTE_RATIO = 0.7;
const BUS_MIN_DISTANCE_M = 800;

/** Bike sustained speed envelope (plan: sustained 9–25 km/h, no rail pattern). */
const BIKE_MIN_AVG_KMH = 9;
const BIKE_MAX_AVG_KMH = 25;
const BIKE_MAX_SEG_KMH = 34;
const BIKE_MIN_DISTANCE_M = 600;
const BIKE_MAX_DISTANCE_M = 25_000;
const BIKE_MAX_GAP_S = 6 * 60;
const BIKE_MAX_JUMP_M = 1500;
const BIKE_MIN_POINTS = 4;
const BIKE_MIN_POINTS_PER_KM = 0.8;

const CITIBIKE_DOCK_M = 65;
const CITIBIKE_MIN_DISPLACEMENT_M = 300;
const CITIBIKE_MIN_DOCK_SEP_M = 250;
const CITIBIKE_MAX_JUMP_M = 900;
const CITIBIKE_MIN_KMH = 7;
const CITIBIKE_MAX_KMH = 28;
const CITIBIKE_MAX_PEAK_KMH = 38;

const CLEAN_ACC_M = 65;
const KMH_TO_MPH = 0.621371;

export type LegKind = "walk" | "motorized";

export interface TripLeg {
  kind: LegKind;
  points: RecorderLocation[];
  durationS: number;
  distanceM: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  hasUndergroundGap: boolean;
}

function stepSpeedKmh(a: RecorderLocation, b: RecorderLocation): number {
  const dt = b.tst - a.tst;
  if (dt <= 0) return 0;
  const d = haversineMeters(a.lat, a.lon, b.lat, b.lon);
  return (d / 1000) / (dt / 3600);
}

function legMetrics(points: RecorderLocation[]): Omit<TripLeg, "kind"> {
  if (points.length < 2) {
    return {
      points,
      durationS: 0,
      distanceM: 0,
      avgSpeedKmh: 0,
      maxSpeedKmh: 0,
      hasUndergroundGap: false,
    };
  }
  const durationS = Math.max(1, points.at(-1)!.tst - points[0]!.tst);
  const distanceM = pathLengthM(points.map((p) => ({ lat: p.lat, lon: p.lon })));
  const avgSpeedKmh = (distanceM / 1000) / (durationS / 3600);
  let maxSpeedKmh = 0;
  let hasUndergroundGap = false;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dt = b.tst - a.tst;
    const d = haversineMeters(a.lat, a.lon, b.lat, b.lon);
    const spd = dt > 0 ? (d / 1000) / (dt / 3600) : 0;
    if (spd > maxSpeedKmh) maxSpeedKmh = spd;
    if (
      dt >= NYC_UNDERGROUND_GAP_MIN_S &&
      d >= NYC_UNDERGROUND_GAP_MIN_M &&
      spd >= 8 &&
      spd <= 80
    ) {
      hasUndergroundGap = true;
    }
  }
  return {
    points,
    durationS,
    distanceM,
    avgSpeedKmh,
    maxSpeedKmh,
    hasUndergroundGap,
  };
}

/**
 * Step 2 (Gong et al. 2012): Split a trip into alternating walk and motorized legs.
 * A walk leg lasts >= 60 s with max speed <= 10 km/h and avg speed <= 6 km/h.
 */
export function splitTripIntoLegs(
  rawPoints: readonly RecorderLocation[],
): TripLeg[] {
  const points = trimStationaryEnds(rawPoints);
  if (points.length < 2) {
    return points.length
      ? [{ kind: "walk", ...legMetrics([...points]) }]
      : [];
  }

  // Classify each consecutive step as slow (<= 10 km/h) or fast (> 10 km/h).
  const stepIsSlow: boolean[] = [];
  for (let i = 1; i < points.length; i++) {
    const spd = stepSpeedKmh(points[i - 1]!, points[i]!);
    stepIsSlow.push(spd <= NYC_WALK_MAX_SPEED_KMH);
  }

  // Group contiguous runs of slow vs fast steps into candidate legs.
  const runs: Array<{ slow: boolean; startIdx: number; endIdx: number }> = [];
  let curSlow = stepIsSlow[0]!;
  let startIdx = 0;
  for (let i = 1; i < stepIsSlow.length; i++) {
    if (stepIsSlow[i] !== curSlow) {
      runs.push({ slow: curSlow, startIdx, endIdx: i });
      curSlow = stepIsSlow[i]!;
      startIdx = i;
    }
  }
  runs.push({ slow: curSlow, startIdx, endIdx: stepIsSlow.length });

  // Evaluate each slow run against the paper's walk criteria; merge adjacent same-kind legs.
  const legs: TripLeg[] = [];
  for (const run of runs) {
    const pts = points.slice(run.startIdx, run.endIdx + 1);
    const m = legMetrics(pts);
    const isWalk =
      run.slow &&
      m.durationS >= NYC_WALK_MIN_DURATION_S &&
      m.maxSpeedKmh <= NYC_WALK_MAX_SPEED_KMH &&
      m.avgSpeedKmh <= NYC_WALK_AVG_SPEED_KMH;
    const kind: LegKind = isWalk ? "walk" : "motorized";
    const prev = legs.at(-1);
    if (prev && prev.kind === kind) {
      const mergedPts = [...prev.points, ...pts.slice(1)];
      legs[legs.length - 1] = { kind, ...legMetrics(mergedPts) };
    } else {
      legs.push({ kind, ...m });
    }
  }
  return legs;
}

/** Pick the dominant motorized leg (longest distance) so walk access/egress doesn't skew GIS matching. */
export function extractDominantMotorizedLeg(legs: readonly TripLeg[]): TripLeg | null {
  let best: TripLeg | null = null;
  for (const leg of legs) {
    if (leg.kind !== "motorized") continue;
    if (!best || leg.distanceM > best.distanceM) {
      best = leg;
    }
  }
  return best;
}

function mphStr(kmh: number): string {
  return `${Math.round(kmh * KMH_TO_MPH)} mph`;
}

function maxDenseAccelerationMps2(points: readonly RecorderLocation[]): number {
  let maxAccel = 0;
  for (let i = 2; i < points.length; i++) {
    const a = points[i - 2]!;
    const b = points[i - 1]!;
    const c = points[i]!;
    const dt1 = b.tst - a.tst;
    const dt2 = c.tst - b.tst;
    if (dt1 <= 0 || dt2 <= 0 || dt1 > 30 || dt2 > 30) continue;
    const v1 = haversineMeters(a.lat, a.lon, b.lat, b.lon) / dt1;
    const v2 = haversineMeters(b.lat, b.lon, c.lat, c.lon) / dt2;
    const accel = Math.abs(v2 - v1) / ((dt1 + dt2) / 2);
    if (accel > maxAccel) maxAccel = accel;
  }
  return maxAccel;
}

/**
 * Step 3b (Gong et al. 2012 / Bialostozky 2009): Bus vs Car scoring using MTA Bus GTFS.
 */
export function matchBusLeg(
  leg: TripLeg,
  pack: TransitPackIndex,
): Partial<TransportInference> & Pick<TransportInference, "mode"> | null {
  const { points, distanceM, avgSpeedKmh, maxSpeedKmh } = leg;
  if (!pack.busRoutes.length) return null;
  if (points.length < 3 || distanceM < BUS_MIN_DISTANCE_M) return null;
  if (
    maxSpeedKmh >= NYC_BUS_MAX_SPEED_KMH ||
    maxSpeedKmh > BUS_LOCAL_MAX_SEG_KMH ||
    avgSpeedKmh < BUS_MIN_AVG_KMH ||
    avgSpeedKmh > BUS_MAX_AVG_KMH
  ) {
    return null;
  }
  if (maxDenseAccelerationMps2(points) >= NYC_BUS_MAX_ACCEL_MPS2) return null;

  const start = points[0]!;
  const end = points.at(-1)!;
  const candidates = candidateBusRoutes(
    start.lat,
    start.lon,
    end.lat,
    end.lon,
    pack,
    BUS_END_PROXIMITY_M,
  );
  if (!candidates.length) return null;

  const clean = points.filter((p) => (p.acc ?? 99) <= CLEAN_ACC_M);
  const sample = clean.length >= 3 ? clean : points;

  let bestRoute: BusRouteMeta | null = null;
  let bestMeanM = Infinity;

  for (const route of candidates) {
    const startD = distanceToPolylineM(start.lat, start.lon, route.polyline);
    const endD = distanceToPolylineM(end.lat, end.lon, route.polyline);
    if (startD > BUS_END_PROXIMITY_M || endD > BUS_END_PROXIMITY_M) continue;

    let onRoute = 0;
    let sumD = 0;
    for (const p of sample) {
      const d = distanceToPolylineM(p.lat, p.lon, route.polyline);
      sumD += d;
      if (d <= BUS_CORRIDOR_M) onRoute++;
    }
    const ratio = onRoute / sample.length;
    const meanD = sumD / sample.length;
    if (ratio >= BUS_MIN_ON_ROUTE_RATIO && meanD <= BUS_MEAN_PERP_M && meanD < bestMeanM) {
      bestMeanM = meanD;
      bestRoute = route;
    }
  }

  if (!bestRoute) return null;

  return {
    mode: "transit",
    label: "Bus",
    subtype: "bus",
    confidence: sample.length >= 4 && bestMeanM <= 70 ? "high" : "medium",
    reason: `MTA Bus · ${bestRoute.id} · ${mphStr(avgSpeedKmh)} avg`,
    transit: {
      system: "nyc-bus",
      legs: [],
      transfers: [],
      signals: [`MTA Bus ${bestRoute.id}`],
    },
    source: "geo-local",
  };
}

function matchCommuterRailLeg(
  leg: TripLeg,
  pack: TransitPackIndex,
): (Partial<TransportInference> & Pick<TransportInference, "mode">) | null {
  const { points, avgSpeedKmh } = leg;
  if (points.length < 2) return null;
  const start = points[0]!;
  const end = points.at(-1)!;
  const origins = nearestCommuterStations(start.lat, start.lon, pack, 3, 950);
  const dests = nearestCommuterStations(end.lat, end.lon, pack, 3, 950);
  if (!origins.length || !dests.length) return null;

  for (const o of origins) {
    for (const d of dests) {
      if (o.station.id === d.station.id || o.system !== d.system) continue;
      if (o.distanceM > 800 || d.distanceM > 800) continue;

      const branches: CommuterBranch[] =
        o.system === "lirr" ? pack.raw.lirr.branches : pack.raw.mnr.branches;
      const shared = branches.find(
        (b) => b.stations.includes(o.station.id) && b.stations.includes(d.station.id),
      );
      if (!shared) continue;

      let perpSum = 0;
      for (const p of points) {
        perpSum += Math.min(800, distanceToPolylineM(p.lat, p.lon, shared.polyline));
      }
      const meanPerp = perpSum / points.length;
      if (meanPerp > 750) continue;
      if (avgSpeedKmh < 18 || avgSpeedKmh > 170) continue;

      const sysLabel = o.system === "lirr" ? "LIRR" : "Metro-North";
      const colorHex = o.system === "lirr" ? "#0039A6" : "#0039A6";
      return {
        mode: "train",
        label: "Train",
        subtype: "commuter_rail",
        confidence: meanPerp < 220 ? "high" : "medium",
        reason: `${sysLabel} · ${o.station.name} → ${d.station.name}`,
        transit: {
          system: o.system === "lirr" ? "lirr" : "metro-north",
          legs: [
            {
              lines: [shared.name ?? sysLabel],
              fromStation: o.station.name,
              toStation: d.station.name,
              colorHex,
              textColorHex: "#FFFFFF",
            },
          ],
          transfers: [],
          signals: [sysLabel],
        },
        source: "geo-local",
      };
    }
  }
  return null;
}

function matchBikeLeg(
  leg: TripLeg,
  fullPoints: readonly RecorderLocation[],
  pack: TransitPackIndex,
): (Partial<TransportInference> & Pick<TransportInference, "mode">) | null {
  const { points, distanceM, avgSpeedKmh, maxSpeedKmh, hasUndergroundGap } = leg;
  if (hasUndergroundGap || points.length < 2) return null;

  let maxGapS = 0;
  let maxJumpM = 0;
  let degradedCount = 0;
  for (let i = 0; i < points.length; i++) {
    if ((points[i]!.acc ?? 30) > CLEAN_ACC_M) degradedCount++;
    if (i > 0) {
      const a = points[i - 1]!;
      const b = points[i]!;
      maxGapS = Math.max(maxGapS, b.tst - a.tst);
      maxJumpM = Math.max(maxJumpM, haversineMeters(a.lat, a.lon, b.lat, b.lon));
    }
  }
  const degradedAccRatio = degradedCount / points.length;
  const km = Math.max(0.05, distanceM / 1000);
  const pointsPerKm = points.length / km;

  // Reject if points predominantly sit on subway tracks with a sparse jump.
  const onSubwayRatio =
    points.filter((p) => minDistanceToSubwayTracksM(p.lat, p.lon, pack) <= 80).length /
    points.length;

  // 1. Citi Bike dock-to-dock match (must be real point-to-point cycling, not sparse
  //    taxi/car jumps or stationary Home->Home loops near neighborhood docks)
  const trimmedFull = trimStationaryEnds(fullPoints);
  const fullM = legMetrics(trimmedFull);
  const start = fullPoints[0]!;
  const end = fullPoints.at(-1)!;
  const displacementM = haversineMeters(start.lat, start.lon, end.lat, end.lon);
  const startDock = nearestCitibikeDocks(start.lat, start.lon, pack, 1, CITIBIKE_DOCK_M)[0];
  const endDock = nearestCitibikeDocks(end.lat, end.lon, pack, 1, CITIBIKE_DOCK_M)[0];
  const dockSepM =
    startDock && endDock
      ? haversineMeters(startDock.lat, startDock.lon, endDock.lat, endDock.lon)
      : 0;
  if (
    startDock &&
    endDock &&
    displacementM >= CITIBIKE_MIN_DISPLACEMENT_M &&
    dockSepM >= CITIBIKE_MIN_DOCK_SEP_M &&
    points.length >= BIKE_MIN_POINTS &&
    avgSpeedKmh >= CITIBIKE_MIN_KMH &&
    avgSpeedKmh <= CITIBIKE_MAX_KMH &&
    maxSpeedKmh <= CITIBIKE_MAX_PEAK_KMH &&
    fullM.avgSpeedKmh >= CITIBIKE_MIN_KMH &&
    fullM.avgSpeedKmh <= CITIBIKE_MAX_KMH &&
    fullM.maxSpeedKmh <= CITIBIKE_MAX_PEAK_KMH &&
    maxGapS <= 6 * 60 &&
    maxJumpM <= CITIBIKE_MAX_JUMP_M &&
    onSubwayRatio < 0.75
  ) {
    return {
      mode: "bike",
      label: "Cycling",
      subtype: "citibike",
      confidence: "high",
      reason: `Citi Bike dock to dock · ${mphStr(avgSpeedKmh)} avg`,
      transit: {
        system: "citibike",
        legs: [],
        transfers: [],
        signals: ["Citi Bike dock to dock"],
      },
      source: "geo-local",
    };
  }

  // Do not infer Cycling from speed alone (9–25 km/h overlaps normal NYC car traffic).
  // Cycling requires positive evidence (verified Citi Bike dock-to-dock here, or OSM bike-path
  // alignment from the server classifier).

  return null;
}

export interface NycRuleInput {
  trip: TripSegment;
  points: RecorderLocation[];
  gaps: GapSegment[];
  pack: TransitPackIndex;
}

/**
 * Full Gong et al. (2012) / NYMTC (2009) NYC rule classifier.
 * Returns a TransportInference overlay when a rule decides the mode, or null to fall back.
 */
export function classifyNycTripRules(
  input: NycRuleInput,
): (Partial<TransportInference> & Pick<TransportInference, "mode">) | null {
  const { points, gaps, pack } = input;
  if (points.length < 2) return null;

  const legs = splitTripIntoLegs(points);
  const fullMetrics = legMetrics(trimStationaryEnds(points));
  const core = extractDominantMotorizedLeg(legs);

  // 1. Walk-only trip: no motorized leg, OR whole trip satisfies Gong walk bounds.
  const wholeTripIsWalk =
    fullMetrics.distanceM < 8_000 &&
    fullMetrics.avgSpeedKmh <= NYC_WALK_AVG_SPEED_KMH &&
    fullMetrics.maxSpeedKmh <= NYC_WALK_MAX_SPEED_KMH;
  const shortSlowHop =
    fullMetrics.distanceM < 500 &&
    fullMetrics.avgSpeedKmh <= 7.5 &&
    fullMetrics.maxSpeedKmh <= 10.5;

  if (!core || wholeTripIsWalk || shortSlowHop) {
    return {
      mode: "walk",
      label: "Walking",
      confidence: "high",
      avgSpeedKmh: fullMetrics.avgSpeedKmh,
      maxSpeedKmh: fullMetrics.maxSpeedKmh,
      reason: `Walking · ${mphStr(fullMetrics.avgSpeedKmh)} avg`,
      source: "geo-local",
    };
  }

  const wholeOnTrackCount = points.filter(
    (p) => minDistanceToSubwayTracksM(p.lat, p.lon, pack) <= 250,
  ).length;
  const wholeMeetsTrackInvariant =
    wholeOnTrackCount >= 2 && wholeOnTrackCount / points.length >= 0.5;

  const formatSubway = (sub: NonNullable<ReturnType<typeof matchSubwayTrip>>) => {
    const lines = sub.transit?.legs.flatMap((l) => l.lines) ?? [];
    return {
      ...sub,
      label: "Subway",
      subtype: "subway" as const,
      reason:
        lines.length > 0
          ? `NYC Subway · ${[...new Set(lines)].join("/")}`
          : "NYC Subway (track-verified)",
      source: "geo-local" as const,
    };
  };

  // Check Citi Bike dock-to-dock first when trip has steady surface GPS (no underground gap),
  // since many Manhattan Citi Bike docks sit within 600 m of subway stations.
  const bikeCandidate = matchBikeLeg(core, points, pack);
  if (
    bikeCandidate?.subtype === "citibike" &&
    !core.hasUndergroundGap &&
    gaps.length === 0 &&
    core.avgSpeedKmh <= 24
  ) {
    return bikeCandidate;
  }

  // 2a. Strict Subway (both ends within 600 m of stations + on-track verification).
  if (wholeMeetsTrackInvariant) {
    const strictCore =
      core.points.length >= 2
        ? matchSubwayTrip(pack, { points: core.points, gaps, allowRelaxedEnds: false })
        : null;
    const strictFull =
      strictCore ?? matchSubwayTrip(pack, { points, gaps, allowRelaxedEnds: false });
    if (strictFull) return formatSubway(strictFull);
  }

  // 3. Commuter rail (LIRR / Metro-North) on core leg or full points.
  const commuter =
    matchCommuterRailLeg(core, pack) ??
    matchCommuterRailLeg({ kind: "motorized", ...fullMetrics }, pack);
  if (commuter) return commuter;

  if (bikeCandidate?.subtype === "citibike") return bikeCandidate;

  // 2b. Relaxed-end Subway (ends up to 1200 m from stations when points sit solidly on track).
  if (wholeMeetsTrackInvariant) {
    const relaxedCore =
      core.points.length >= 2
        ? matchSubwayTrip(pack, { points: core.points, gaps, allowRelaxedEnds: true })
        : null;
    const relaxedFull =
      relaxedCore ?? matchSubwayTrip(pack, { points, gaps, allowRelaxedEnds: true });
    if (relaxedFull) return formatSubway(relaxedFull);
  }

  // 4. MTA Bus (begins & ends near bus route, follows route polyline, < 55 mph, < 1.5 m/s^2).
  const bus = matchBusLeg(core, pack);
  if (bus) return bus;

  // 5. Sustained street / bike-path cycling (9–25 km/h, no rail pattern).
  if (bikeCandidate) return bikeCandidate;

  // 6. Car vs ambiguous Transit on remaining motorized core leg.
  const maxGapS = core.points.reduce((m, p, i) => {
    if (i === 0) return m;
    return Math.max(m, p.tst - core.points[i - 1]!.tst);
  }, 0);
  const degradedCount = core.points.filter((p) => (p.acc ?? 30) > CLEAN_ACC_M).length;
  const steadySurface =
    degradedCount / core.points.length < 0.35 && maxGapS < 12 * 60;

  if (
    core.avgSpeedKmh >= 12 ||
    core.maxSpeedKmh >= 28 ||
    (steadySurface && core.maxSpeedKmh >= 18)
  ) {
    const isHighway = core.avgSpeedKmh >= 65 || core.maxSpeedKmh >= 85;
    return {
      mode: "car",
      label: "Driving",
      confidence: isHighway || (steadySurface && core.distanceM >= 2500) ? "high" : "medium",
      reason: isHighway
        ? `Highway speeds · ${mphStr(core.avgSpeedKmh)} avg`
        : `Road speeds · ${mphStr(core.avgSpeedKmh)} avg`,
      source: "geo-local",
    };
  }

  // Remaining low-speed sparse motorized movement (didn't match walk, subway, bus, bike, or car).
  return {
    mode: "transit",
    label: "Transit",
    confidence: "low",
    reason: `Urban movement · ${mphStr(core.avgSpeedKmh)} avg`,
    source: "geo-local",
  };
}
