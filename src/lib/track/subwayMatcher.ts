import type {
  GapSegment,
  RecorderLocation,
  SubwayLeg,
  TransitDetails,
  TransportInference,
} from "@/types/contracts";
import { haversineMeters, pathLengthM } from "@/lib/geo/distance";
import {
  distanceToPolylineM,
  isInsideTransitPack,
  minDistanceToSubwayTracksM,
  nearestSubwayComplexes,
  type SubwayComplex,
  type SubwayRouteMeta,
  type TransitPackIndex,
} from "./transitPack";

const STATION_RADIUS_M = 600;
const RELAXED_STATION_RADIUS_M = 1200;
const ON_TRACK_VERIFY_M = 250;
const RELAXED_CORRIDOR_M = 300;
const UNDERGROUND_GAP_MIN_S = 360;
const UNDERGROUND_GAP_MIN_M = 500;
const MIN_COMPLEX_SEPARATION_M = 450;
const MAX_OFF_TRACK_M = 400;
const CLEAN_ACC_M = 65;
const MIN_SUBWAY_SPEED_KMH = 8;
const MAX_SUBWAY_SPEED_KMH = 68;
const MIN_BLACKOUT_S = 180;

export interface SubwayMatchInput {
  points: RecorderLocation[];
  gaps?: GapSegment[];
  /** Allow ends up to 1200 m from stations when points sit solidly on the route GTFS shape. */
  allowRelaxedEnds?: boolean;
}

function normalizeLineId(routeId: string): string {
  return routeId.replace(/X$/, "");
}

/** One MTA bullet per trunk line, preserving first-seen order. */
export function dedupeLineBullets(lineIds: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of lineIds) {
    const bullet = normalizeLineId(id);
    if (seen.has(bullet)) continue;
    seen.add(bullet);
    out.push(bullet);
  }
  return out;
}

function legBulletKey(leg: SubwayLeg): string {
  return dedupeLineBullets(leg.lines).slice().sort().join("/");
}

function mergeConsecutiveEquivalentLegs(legs: SubwayLeg[]): SubwayLeg[] {
  const merged: SubwayLeg[] = [];
  for (const leg of legs) {
    const lines = dedupeLineBullets(leg.lines);
    const normalized: SubwayLeg = { ...leg, lines };
    const prev = merged.at(-1);
    if (prev && legBulletKey(prev) === legBulletKey(normalized)) {
      merged[merged.length - 1] = {
        ...prev,
        lines: dedupeLineBullets([...prev.lines, ...normalized.lines]),
        toStation: normalized.toStation,
      };
    } else {
      merged.push(normalized);
    }
  }
  return merged;
}

function linesShareTrunk(a: string, b: string): boolean {
  return normalizeLineId(a) === normalizeLineId(b);
}

function routeIndexBetween(
  route: SubwayRouteMeta,
  fromId: string,
  toId: string,
): { ok: boolean; start: number; end: number } {
  const iFrom = route.stations.indexOf(fromId);
  const iTo = route.stations.indexOf(toId);
  if (iFrom < 0 || iTo < 0 || iFrom === iTo) return { ok: false, start: -1, end: -1 };
  return { ok: true, start: Math.min(iFrom, iTo), end: Math.max(iFrom, iTo) };
}

function collectEquivalentLines(
  pack: TransitPackIndex,
  fromId: string,
  toId: string,
): string[][] {
  const groups: string[][] = [];
  for (const route of pack.raw.subway.routes) {
    const span = routeIndexBetween(route, fromId, toId);
    if (!span.ok) continue;
    const key = normalizeLineId(route.id);
    let group = groups.find((g) => g.some((id) => linesShareTrunk(id, key)));
    if (!group) {
      group = [];
      groups.push(group);
    }
    if (!group.includes(route.id) && !group.some((id) => linesShareTrunk(id, route.id))) {
      group.push(route.id);
    }
  }
  return groups.map((g) =>
    [...g].sort((a, b) => normalizeLineId(a).localeCompare(normalizeLineId(b))),
  );
}

interface PathCandidate {
  score: number;
  legs: SubwayLeg[];
  transfers: string[];
  signals: string[];
}

function stationLabel(pack: TransitPackIndex, id: string): string {
  return pack.subwayById.get(id)?.name ?? id;
}

function buildLeg(
  pack: TransitPackIndex,
  lineIds: string[],
  fromId: string,
  toId: string,
): SubwayLeg | null {
  const primary = lineIds[0];
  const route = pack.subwayRoutesById.get(primary);
  if (!route) return null;
  const displayLines = dedupeLineBullets(lineIds);
  return {
    lines: displayLines,
    fromStation: stationLabel(pack, fromId),
    toStation: stationLabel(pack, toId),
    colorHex: route.colorHex,
    textColorHex: route.textColorHex,
  };
}

function findDirectPaths(
  pack: TransitPackIndex,
  origin: SubwayComplex,
  dest: SubwayComplex,
  originWalkM: number,
  destWalkM: number,
  points: RecorderLocation[],
  gapBonus: number,
  durationS: number,
  distanceM: number,
): PathCandidate[] {
  const groups = collectEquivalentLines(pack, origin.id, dest.id);
  const out: PathCandidate[] = [];
  for (const lineGroup of groups) {
    const route = pack.subwayRoutesById.get(lineGroup[0]);
    if (!route) continue;
    const polyScore = perpendicularScore(points, route.polyline);
    const timeScore = travelTimeScore(durationS, distanceM);
    const score =
      originWalkM +
      destWalkM +
      polyScore +
      timeScore -
      gapBonus;
    const leg = buildLeg(pack, lineGroup, origin.id, dest.id);
    if (!leg) continue;
    const sharedNote = lineGroup.length > 1 ? `shared-trunk:${lineGroup.join("/")}` : "";
    out.push({
      score,
      legs: [leg],
      transfers: [],
      signals: sharedNote ? [sharedNote] : [],
    });
  }
  return out;
}

function hubComplexIds(pack: TransitPackIndex, hubId: string): string[] {
  const hub = pack.subwayById.get(hubId);
  if (!hub) return [];
  const ids = new Set<string>([hubId]);
  for (const t of hub.transferTo) ids.add(t);
  return [...ids];
}

function findOneTransferPaths(
  pack: TransitPackIndex,
  origin: SubwayComplex,
  dest: SubwayComplex,
  originWalkM: number,
  destWalkM: number,
  points: RecorderLocation[],
  gapBonus: number,
  durationS: number,
  distanceM: number,
): PathCandidate[] {
  const out: PathCandidate[] = [];
  const transferIds = new Set([
    ...origin.transferTo,
    ...dest.transferTo,
    ...pack.subwayById
      .values()
      .filter((c) => {
        const dO = haversineMeters(origin.lat, origin.lon, c.lat, c.lon);
        const dD = haversineMeters(dest.lat, dest.lon, c.lat, c.lon);
        return dO < 4000 || dD < 4000;
      })
      .map((c) => c.id),
  ]);

  for (const transferHub of transferIds) {
    if (transferHub === origin.id || transferHub === dest.id) continue;
    const hubNodes = hubComplexIds(pack, transferHub);

    for (const leg1EndId of hubNodes) {
      for (const leg2StartId of hubNodes) {
        const leg1End = pack.subwayById.get(leg1EndId);
        const leg2Start = pack.subwayById.get(leg2StartId);
        if (!leg1End || !leg2Start) continue;
        if (leg1EndId === origin.id || leg2StartId === dest.id) continue;

        const leg1Groups = collectEquivalentLines(pack, origin.id, leg1EndId);
        const leg2Groups = collectEquivalentLines(pack, leg2StartId, dest.id);
        if (leg1Groups.length === 0 || leg2Groups.length === 0) continue;

        const transferLabel =
          leg1EndId === leg2StartId
            ? stationLabel(pack, leg1EndId)
            : `${stationLabel(pack, leg1EndId)} ↔ ${stationLabel(pack, leg2StartId)}`;

        for (const g1 of leg1Groups) {
          for (const g2 of leg2Groups) {
        const r1 = pack.subwayRoutesById.get(g1[0]);
        const r2 = pack.subwayRoutesById.get(g2[0]);
        if (!r1 || !r2) continue;
        const polyScore =
          perpendicularScore(points, r1.polyline) * 0.55 +
          perpendicularScore(points, r2.polyline) * 0.45;
        const timeScore = travelTimeScore(durationS, distanceM);
        const score =
          originWalkM +
          destWalkM +
          polyScore +
          timeScore +
          120 -
          gapBonus;
            const legA = buildLeg(pack, g1, origin.id, leg1EndId);
            const legB = buildLeg(pack, g2, leg2StartId, dest.id);
            if (!legA || !legB) continue;
            out.push({
              score,
              legs: [legA, legB],
              transfers: [transferLabel],
              signals: ["one-transfer"],
            });
          }
        }
      }
    }
  }
  return out;
}

function perpendicularScore(
  points: RecorderLocation[],
  polyline: [number, number][],
): number {
  const clean = points.filter((p) => (p.acc ?? 99) <= CLEAN_ACC_M);
  const sample = clean.length >= 2 ? clean : points;
  if (sample.length === 0) return 500;
  let sum = 0;
  for (const p of sample) {
    sum += Math.min(800, distanceToPolylineM(p.lat, p.lon, polyline));
  }
  return sum / sample.length;
}

function travelTimeScore(durationS: number, distanceM: number): number {
  if (durationS <= 0) return 100;
  const kmh = distanceM / 1000 / (durationS / 3600);
  if (kmh >= MIN_SUBWAY_SPEED_KMH && kmh <= MAX_SUBWAY_SPEED_KMH) return 0;
  const low = Math.max(0, MIN_SUBWAY_SPEED_KMH - kmh) * 8;
  const high = Math.max(0, kmh - MAX_SUBWAY_SPEED_KMH) * 6;
  return low + high;
}

function gapBlackoutBonus(
  gaps: GapSegment[] | undefined,
  points: RecorderLocation[],
  pack: TransitPackIndex,
): number {
  if (!gaps?.length) return 0;
  let bonus = 0;
  for (const g of gaps) {
    if (g.durationS < MIN_BLACKOUT_S) continue;
    const mid = {
      lat: (g.fromLat + g.toLat) / 2,
      lon: (g.fromLon + g.toLon) / 2,
    };
    if (minDistanceToSubwayTracksM(mid.lat, mid.lon, pack) < 350) {
      bonus += 80;
    }
  }
  // Rescaled Gong et al. underground gap rule (360 s & 500 m for ~3–5 min Find My fixes).
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dt = b.tst - a.tst;
    const d = haversineMeters(a.lat, a.lon, b.lat, b.lon);
    if (dt >= UNDERGROUND_GAP_MIN_S && d >= UNDERGROUND_GAP_MIN_M) {
      const midLat = (a.lat + b.lat) / 2;
      const midLon = (a.lon + b.lon) / 2;
      if (
        minDistanceToSubwayTracksM(a.lat, a.lon, pack) <= 350 &&
        minDistanceToSubwayTracksM(b.lat, b.lon, pack) <= 350 &&
        minDistanceToSubwayTracksM(midLat, midLon, pack) <= 450
      ) {
        bonus += 80;
      }
    }
  }
  if (points.length >= 2) {
    const durationS = points.at(-1)!.tst - points[0]!.tst;
    if (durationS >= MIN_BLACKOUT_S) {
      const offTrack = points.every(
        (p) => minDistanceToSubwayTracksM(p.lat, p.lon, pack) < 500,
      );
      if (offTrack) bonus += 40;
    }
  }
  return bonus;
}

function passesHardGate(
  pack: TransitPackIndex,
  points: RecorderLocation[],
  origin: SubwayComplex,
  dest: SubwayComplex,
): boolean {
  const sep = haversineMeters(origin.lat, origin.lon, dest.lat, dest.lon);
  if (sep < MIN_COMPLEX_SEPARATION_M) return false;

  const clean = points.filter((p) => (p.acc ?? 99) <= CLEAN_ACC_M);
  if (clean.length >= 3) {
    const far = clean.filter(
      (p) => minDistanceToSubwayTracksM(p.lat, p.lon, pack) > MAX_OFF_TRACK_M,
    );
    if (far.length >= 2 && far.length / clean.length >= 0.45) return false;
  }

  const durationS = Math.max(1, points.at(-1)!.tst - points[0]!.tst);
  const coords = points.map((p) => ({ lat: p.lat, lon: p.lon }));
  const distanceM = pathLengthM(coords);
  const kmh = distanceM / 1000 / (durationS / 3600);
  if (kmh < MIN_SUBWAY_SPEED_KMH || kmh > MAX_SUBWAY_SPEED_KMH) return false;

  return true;
}

/** Hard invariant: never call a trip Subway unless its dots sit on subway track. */
function passesOnTrackVerification(
  pack: TransitPackIndex,
  points: RecorderLocation[],
  relaxed: boolean,
): boolean {
  if (points.length < 2) return false;
  const allOn250 = points.filter(
    (p) => minDistanceToSubwayTracksM(p.lat, p.lon, pack) <= ON_TRACK_VERIFY_M,
  ).length;
  if (allOn250 < 2 || allOn250 / points.length < 0.5) return false;
  const clean = points.filter((p) => (p.acc ?? 99) <= CLEAN_ACC_M);
  const sample = clean.length >= 2 ? clean : points;
  if (relaxed) {
    const onTrack300 = sample.filter(
      (p) => minDistanceToSubwayTracksM(p.lat, p.lon, pack) <= RELAXED_CORRIDOR_M,
    ).length;
    return onTrack300 / sample.length >= 0.65;
  }
  return true;
}

export function matchSubwayTrip(
  pack: TransitPackIndex,
  input: SubwayMatchInput,
): Pick<TransportInference, "mode" | "label" | "subtype" | "confidence" | "transit"> | null {
  const { points, gaps, allowRelaxedEnds } = input;
  if (points.length < 2) return null;

  const start = points[0]!;
  const end = points.at(-1)!;
  if (
    !isInsideTransitPack(start.lat, start.lon, pack) &&
    !isInsideTransitPack(end.lat, end.lon, pack)
  ) {
    return null;
  }

  let origins = nearestSubwayComplexes(
    start.lat,
    start.lon,
    pack,
    3,
    STATION_RADIUS_M,
  );
  let dests = nearestSubwayComplexes(
    end.lat,
    end.lon,
    pack,
    3,
    STATION_RADIUS_M,
  );
  let usedRelaxed = false;
  if ((origins.length === 0 || dests.length === 0) && allowRelaxedEnds) {
    origins = nearestSubwayComplexes(
      start.lat,
      start.lon,
      pack,
      3,
      RELAXED_STATION_RADIUS_M,
    );
    dests = nearestSubwayComplexes(
      end.lat,
      end.lon,
      pack,
      3,
      RELAXED_STATION_RADIUS_M,
    );
    usedRelaxed = true;
  }
  if (origins.length === 0 || dests.length === 0) return null;
  if (!passesOnTrackVerification(pack, points, usedRelaxed)) return null;

  const durationS = Math.max(1, end.tst - start.tst);
  const distanceM = pathLengthM(points.map((p) => ({ lat: p.lat, lon: p.lon })));
  const gapBonus = gapBlackoutBonus(gaps, points, pack);

  const candidates: PathCandidate[] = [];

  for (const o of origins) {
    for (const d of dests) {
      if (o.complex.id === d.complex.id) continue;
      if (
        !passesHardGate(pack, points, o.complex, d.complex)
      ) {
        continue;
      }
      candidates.push(
        ...findDirectPaths(
          pack,
          o.complex,
          d.complex,
          o.distanceM,
          d.distanceM,
          points,
          gapBonus,
          durationS,
          distanceM,
        ),
        ...findOneTransferPaths(
          pack,
          o.complex,
          d.complex,
          o.distanceM,
          d.distanceM,
          points,
          gapBonus,
          durationS,
          distanceM,
        ),
      );
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.score - b.score);
  const best = candidates[0]!;

  const legs = mergeConsecutiveEquivalentLegs(best.legs);
  const transit: TransitDetails = {
    system: "nyc-subway",
    legs,
    transfers: best.transfers,
    signals: best.signals,
  };

  return {
    mode: "subway",
    label: "Subway",
    subtype: "subway",
    confidence: best.score < 400 ? "high" : "medium",
    transit,
  };
}