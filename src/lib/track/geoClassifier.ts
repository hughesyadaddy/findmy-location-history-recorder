import type {
  GapSegment,
  RecorderLocation,
  SubwayLeg,
  TransitDetails,
  TransportInference,
  TripSegment,
} from "@/types/contracts";
import { haversineMeters, pathLengthM } from "@/lib/geo/distance";
import { classifyNycTripRules } from "./nycModeRules";
import { matchSubwayTrip } from "./subwayMatcher";
import {
  distanceToPolylineM,
  isInsideNycMetro,
  isInsideTransitPack,
  nearestCitibikeDocks,
  nearestCommuterStations,
  type CommuterBranch,
  type TransitPackIndex,
} from "./transitPack";
import { guardSparseBikeLocal } from "./sparseBikeGuard";
import {
  inferTransportMode,
  type InferTransportModeOptions,
} from "./transportMode";

type GeoTransportOverlay = Partial<TransportInference> &
  Pick<TransportInference, "mode">;

const GEO_LABEL_BY_MODE: Record<TransportInference["mode"], string> = {
  walk: "Walking",
  bike: "Cycling",
  car: "Driving",
  subway: "Subway",
  train: "Train",
  plane: "Flight",
  transit: "Transit",
};

function withGeoOverlay(
  trip: TripSegment,
  points: RecorderLocation[],
  overlay: GeoTransportOverlay,
  kinematicOptions?: InferTransportModeOptions,
): TransportInference {
  const durationS = trip.durationS ?? Math.max(1, trip.endTst - trip.startTst);
  const base = inferTransportMode({ ...trip, durationS }, points, kinematicOptions);
  const label =
    overlay.label ??
    (overlay.mode !== base.mode ? GEO_LABEL_BY_MODE[overlay.mode] : base.label);
  return {
    ...base,
    ...overlay,
    source: overlay.source ?? "geo-local",
    label,
    reason: overlay.reason ?? base.reason,
  };
}

const CITIBIKE_DOCK_M = 65;
const CITIBIKE_MIN_KMH = 7;
const CITIBIKE_MAX_KMH = 28;
const CITIBIKE_MAX_PEAK_KMH = 38;

export interface TripGeoInput {
  trip: TripSegment;
  points: RecorderLocation[];
  gaps: GapSegment[];
  pack?: TransitPackIndex;
}

function avgSpeedKmh(points: RecorderLocation[]): number {
  if (points.length < 2) return 0;
  const durationS = Math.max(1, points.at(-1)!.tst - points[0]!.tst);
  const distanceM = pathLengthM(points.map((p) => ({ lat: p.lat, lon: p.lon })));
  return distanceM / 1000 / (durationS / 3600);
}

function maxSpeedKmh(points: RecorderLocation[]): number {
  let max = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dt = Math.max(1, b.tst - a.tst);
    const d = haversineMeters(a.lat, a.lon, b.lat, b.lon);
    max = Math.max(max, (d / 1000) / (dt / 3600));
  }
  return max;
}

function nearAirport(
  lat: number,
  lon: number,
  pack: TransitPackIndex,
): { code: string } | null {
  for (const a of pack.airports) {
    const d = haversineMeters(lat, lon, a.lat, a.lon);
    if (d <= a.radiusM) return { code: a.code };
  }
  return null;
}

function detectFlight(
  points: RecorderLocation[],
  pack: TransitPackIndex,
): GeoTransportOverlay | null {
  if (points.length < 2) return null;
  const start = points[0]!;
  const end = points.at(-1)!;
  const startAp = nearAirport(start.lat, start.lon, pack);
  const endAp = nearAirport(end.lat, end.lon, pack);
  const distanceM = pathLengthM(points.map((p) => ({ lat: p.lat, lon: p.lon })));
  const avg = avgSpeedKmh(points);
  if (startAp && endAp && startAp.code !== endAp.code && distanceM > 50_000) {
    return {
      mode: "plane",
      confidence: avg > 150 ? "high" : "medium",
      reason: `Airport to airport · ${startAp.code} → ${endAp.code}`,
    };
  }
  if (
    (startAp || endAp) &&
    distanceM > 120_000 &&
    avg > 200
  ) {
    return {
      mode: "plane",
      confidence: "high",
      reason: "Long-range flight corridor",
    };
  }
  return null;
}

function matchCommuterRail(
  points: RecorderLocation[],
  pack: TransitPackIndex,
): GeoTransportOverlay | null {
  if (points.length < 2) return null;
  const start = points[0]!;
  const end = points.at(-1)!;
  const origins = nearestCommuterStations(start.lat, start.lon, pack, 2, 900);
  const dests = nearestCommuterStations(end.lat, end.lon, pack, 2, 900);
  if (origins.length === 0 || dests.length === 0) return null;

  const o = origins[0]!;
  const d = dests[0]!;
  if (o.station.id === d.station.id) return null;
  if (o.distanceM > 650 || d.distanceM > 650) return null;

  const branches: CommuterBranch[] =
    o.system === "lirr" ? pack.raw.lirr.branches : pack.raw.mnr.branches;
  const system = o.system === "lirr" ? "lirr" : "metro-north";
  const subtype = o.system === "lirr" ? "commuter_rail" : "regional_rail";

  let branch: CommuterBranch | undefined;
  for (const b of branches) {
    const i1 = b.stations.indexOf(o.station.id);
    const i2 = b.stations.indexOf(d.station.id);
    if (i1 >= 0 && i2 >= 0 && i1 !== i2) {
      branch = b;
      break;
    }
  }

  const avg = avgSpeedKmh(points);
  if (avg < 10 || avg > 110) return null;

  if (branch) {
    const offTrack = points.some(
      (p) => distanceToPolylineM(p.lat, p.lon, branch!.polyline) > 2500,
    );
    if (offTrack) return null;
  }

  const leg: SubwayLeg = {
    lines: [branch?.name?.split(" ").slice(0, 2).join(" ") ?? system.toUpperCase()],
    fromStation: o.station.name,
    toStation: d.station.name,
    colorHex: "0039A6",
    textColorHex: "FFFFFF",
  };
  const transit: TransitDetails = {
    system,
    legs: [leg],
    transfers: [],
    signals: ["commuter-rail"],
  };

  return {
    mode: "train",
    subtype,
    confidence: "medium",
    transit,
    reason: `${o.station.name} → ${d.station.name}`,
  };
}

function matchCitibike(
  points: RecorderLocation[],
  pack: TransitPackIndex,
): GeoTransportOverlay | null {
  if (points.length < 4) return null;
  const start = points[0]!;
  const end = points.at(-1)!;
  if (haversineMeters(start.lat, start.lon, end.lat, end.lon) < 300) return null;
  const startDocks = nearestCitibikeDocks(start.lat, start.lon, pack, 1, CITIBIKE_DOCK_M);
  const endDocks = nearestCitibikeDocks(end.lat, end.lon, pack, 1, CITIBIKE_DOCK_M);
  if (startDocks.length === 0 || endDocks.length === 0) return null;
  const sd = startDocks[0]!;
  const ed = endDocks[0]!;
  if (haversineMeters(sd.lat, sd.lon, ed.lat, ed.lon) < 250) return null;

  const avg = avgSpeedKmh(points);
  const max = maxSpeedKmh(points);
  if (avg < CITIBIKE_MIN_KMH || avg > CITIBIKE_MAX_KMH) return null;
  if (max > CITIBIKE_MAX_PEAK_KMH) return null;

  const jittery = points.filter((p) => (p.acc ?? 30) > 80).length > points.length / 2;
  if (jittery) return null;

  return {
    mode: "bike",
    subtype: "citibike",
    confidence: "high",
    reason: "Citi Bike dock to dock",
  };
}

export function classifyTripGeo(input: TripGeoInput): TransportInference {
  const { trip, points, gaps, pack } = input;
  const durationS = trip.durationS ?? Math.max(1, trip.endTst - trip.startTst);
  const tripWithDuration = { ...trip, durationS };

  if (points.length < 2) {
    return inferTransportMode(tripWithDuration, points);
  }

  const insideNyc =
    !!pack &&
    (isInsideTransitPack(points[0]!.lat, points[0]!.lon, pack) ||
      isInsideTransitPack(points.at(-1)!.lat, points.at(-1)!.lon, pack));

  const kinOpts: InferTransportModeOptions = {
    suppressSubwayHeuristic: insideNyc,
  };

  if (pack) {
    const flight = detectFlight(points, pack);
    if (flight) {
      return withGeoOverlay(tripWithDuration, points, flight, kinOpts);
    }

    const insideNycMetro =
      isInsideNycMetro(points[0]!.lat, points[0]!.lon) ||
      isInsideNycMetro(points.at(-1)!.lat, points.at(-1)!.lon);
    if (insideNycMetro) {
      const nycRule = classifyNycTripRules({
        trip: tripWithDuration,
        points,
        gaps,
        pack,
      });
      if (nycRule) {
        return withGeoOverlay(tripWithDuration, points, nycRule, kinOpts);
      }
    }

    const subway = matchSubwayTrip(pack, { points, gaps });
    if (subway) {
      const lines = subway.transit?.legs.flatMap((l) => l.lines) ?? [];
      return withGeoOverlay(
        tripWithDuration,
        points,
        {
          ...subway,
          label: "Subway",
          reason:
            lines.length > 0
              ? `NYC Subway · ${[...new Set(lines)].join("/")}`
              : "NYC Subway (geo-local)",
        },
        kinOpts,
      );
    }

    const bike = matchCitibike(points, pack);
    if (bike) {
      return withGeoOverlay(tripWithDuration, points, bike, kinOpts);
    }

    const commuter = matchCommuterRail(points, pack);
    if (commuter) {
      return withGeoOverlay(tripWithDuration, points, commuter, kinOpts);
    }
  }

  return inferTransportMode(tripWithDuration, points, kinOpts);
}

export function enrichTripsWithGeoTransport(
  trips: TripSegment[],
  locations: RecorderLocation[],
  gaps: GapSegment[],
  pack?: TransitPackIndex,
): TripSegment[] {
  if (!pack) return trips;
  const sorted = [...locations].sort((a, b) => a.tst - b.tst);
  return trips.map((trip) => {
    const points = sorted.filter(
      (p) => p.tst >= trip.startTst && p.tst <= trip.endTst,
    );
    const tripGaps = gaps.filter(
      (g) => g.startTst >= trip.startTst && g.endTst <= trip.endTst,
    );
    const transport = classifyTripGeo({ trip, points, gaps: tripGaps, pack });
    return guardSparseBikeLocal({ ...trip, transport }, points, tripGaps, pack);
  });
}