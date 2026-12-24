import type {
  GapSegment,
  RecorderLocation,
  StopSegment,
  TripSegment,
} from "@/types/contracts";
import { haversineMeters } from "@/lib/geo/distance";
import { filterLocations } from "@/lib/track/filter";
import {
  buildTransitPackIndex,
  parseTransitPackJson,
  type NycTransitPackJson,
  type TransitPackIndex,
} from "@/lib/track/transitPack";
import transitPackJson from "../../../public/data/nyc-transit-pack.json";

let bundledPack: TransitPackIndex | null | undefined;
/** The bundled NYC transit pack (same file the analysis fetches). */
export function bundledTransitPack(): TransitPackIndex | null {
  if (bundledPack === undefined) {
    try {
      bundledPack = parseTransitPackJson(transitPackJson as unknown);
    } catch {
      try {
        bundledPack = buildTransitPackIndex(transitPackJson as unknown as NycTransitPackJson);
      } catch {
        bundledPack = null;
      }
    }
  }
  return bundledPack;
}

export type LngLat = [number, number];

/**
 * Route-line rules (Alex, Dec 24 2026): the drawn line follows the recorded
 * fixes (about every 5 min in practice) and is never averaged, simplified or
 * curved away from them.
 *
 * - Kept fixes: the same points the history analysis uses (filterLocations):
 *   invalid coordinates, accuracy worse than 100 m, single-point A→B→A spikes
 *   and unconfirmed teleport jumps (> 250 km/h over > 500 m) are dropped.
 * - Every kept fix is a vertex of the drawn line; segments between kept fixes
 *   are straight.
 * - Corner rounding: only at interior fixes where the heading changes by more
 *   than FILLET_MIN_TURN_DEG (a direction change that reads as inconsistent at
 *   this sampling). The corner is cut by at most FILLET_CUT_M along each leg,
 *   and never more than 25 % of either leg, so the rounded line stays within
 *   a few metres of the recorded fix.
 * - Subway / train trips matched to a line: each segment between consecutive
 *   fixes follows the matched route's track geometry from the transit pack,
 *   between the track points nearest each fix, so the line follows the tunnel
 *   or bridge instead of cutting across water. Fixes farther than
 *   SNAP_MAX_FIX_TO_TRACK_M from the track keep a straight segment.
 */
export const FILLET_MIN_TURN_DEG = 35;
export const FILLET_CUT_M = 6;
export const SNAP_MAX_FIX_TO_TRACK_M = 700;

const M_PER_DEG_LAT = 110_540;

function mPerDegLon(lat: number): number {
  return 111_320 * Math.cos((lat * Math.PI) / 180);
}

function gapFallsBetween(gaps: GapSegment[], fromTst: number, toTst: number): boolean {
  return gaps.some((g) => g.startTst >= fromTst && g.endTst <= toTst);
}

function same(a: LngLat, b: LngLat): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

export interface TripRoute {
  /** Drawn coordinates, [lon, lat]. */
  coordinates: LngLat[];
  /** Kept recorded fixes (plus stop anchors) the line is built from. */
  fixes: LngLat[];
  /** True when at least one segment was drawn along track geometry. */
  snapped: boolean;
  /** Rail pieces coloured by matched route (empty for non-rail trips). */
  pieces: RouteColorPiece[];
}

/** Kept recorded fixes inside the trip window, time ordered. */
export function keptTripFixes(
  trip: TripSegment,
  locations: RecorderLocation[],
): LngLat[] {
  const kept = filterLocations(locations)
    .filter((l) => l.tst >= trip.startTst && l.tst <= trip.endTst)
    .sort((a, b) => a.tst - b.tst);
  return kept.map((p) => [p.lon, p.lat] as LngLat);
}

/** Slack for matching a trip to its neighbouring stops (seconds). */
const ANCHOR_SLACK_S = 120;

/**
 * Stop the trip leaves from: the stop linked by the analysis
 * (`originStopId`), else the stop that was in progress when the trip
 * started, else the latest stop that ended before the trip started.
 */
export function departureStopForTrip(
  trip: TripSegment,
  stops: StopSegment[],
): StopSegment | undefined {
  if (trip.originStopId) {
    const linked = stops.find((s) => s.id === trip.originStopId);
    if (linked) return linked;
  }
  let containing: StopSegment | undefined;
  for (const s of stops) {
    if (
      s.arriveTst <= trip.startTst + ANCHOR_SLACK_S &&
      s.leaveTst >= trip.startTst - ANCHOR_SLACK_S &&
      (!containing || s.arriveTst > containing.arriveTst)
    ) {
      containing = s;
    }
  }
  if (containing) return containing;
  let prev: StopSegment | undefined;
  for (const s of stops) {
    if (s.leaveTst <= trip.startTst && (!prev || s.leaveTst > prev.leaveTst)) {
      prev = s;
    }
  }
  return prev;
}

/**
 * Stop the trip arrives at: the stop linked by the analysis (`destStopId`),
 * else the stop in progress when the trip ended (its arrival is often a
 * little before the trip's recorded end), else the next stop to start after
 * the trip. Never a stop later than the trip's own destination.
 */
export function arrivalStopForTrip(
  trip: TripSegment,
  stops: StopSegment[],
): StopSegment | undefined {
  if (trip.destStopId) {
    const linked = stops.find((s) => s.id === trip.destStopId);
    if (linked) return linked;
  }
  const sorted = [...stops].sort((a, b) => a.arriveTst - b.arriveTst);
  for (const s of sorted) {
    if (
      s.arriveTst <= trip.endTst + ANCHOR_SLACK_S &&
      s.leaveTst >= trip.endTst - ANCHOR_SLACK_S
    ) {
      return s;
    }
  }
  for (const s of sorted) {
    if (s.arriveTst >= trip.endTst - ANCHOR_SLACK_S) return s;
  }
  return undefined;
}

export function tripFixesWithStopAnchors(
  trip: TripSegment,
  locations: RecorderLocation[],
  stops: StopSegment[],
  gaps: GapSegment[],
): LngLat[] {
  let coords = keptTripFixes(trip, locations);
  if (coords.length === 0) return coords;
  const departure = departureStopForTrip(trip, stops);
  if (departure && !gapFallsBetween(gaps, departure.leaveTst, trip.startTst)) {
    const anchor: LngLat = [departure.lon, departure.lat];
    if (!same(coords[0]!, anchor)) coords = [anchor, ...coords];
  }
  const arrival = arrivalStopForTrip(trip, stops);
  if (
    arrival &&
    !(arrival.arriveTst >= trip.endTst &&
      gapFallsBetween(gaps, trip.endTst, arrival.arriveTst))
  ) {
    const anchor: LngLat = [arrival.lon, arrival.lat];
    const last = coords[coords.length - 1]!;
    if (!same(last, anchor)) coords = [...coords, anchor];
  }
  return coords;
}

function dedupe(coords: LngLat[]): LngLat[] {
  const out: LngLat[] = [];
  for (const c of coords) {
    if (out.length === 0 || !same(out[out.length - 1]!, c)) out.push(c);
  }
  return out;
}

function headingDeg(a: LngLat, b: LngLat): number {
  const lat0 = (a[1] + b[1]) / 2;
  const dx = (b[0] - a[0]) * mPerDegLon(lat0);
  const dy = (b[1] - a[1]) * M_PER_DEG_LAT;
  return (Math.atan2(dx, dy) * 180) / Math.PI;
}

function distM(a: LngLat, b: LngLat): number {
  return haversineMeters(a[1], a[0], b[1], b[0]);
}

function lerpToward(from: LngLat, to: LngLat, meters: number): LngLat {
  const d = distM(from, to);
  if (d <= 0) return from;
  const t = Math.min(1, meters / d);
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
}

/** Light corner rounding; see rules above. */
export function roundCornersLightly(points: LngLat[]): LngLat[] {
  if (points.length < 3) return [...points];
  const out: LngLat[] = [points[0]!];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const c = points[i + 1]!;
    const turn = Math.abs(((headingDeg(b, c) - headingDeg(a, b) + 540) % 360) - 180);
    const cut = Math.min(FILLET_CUT_M, 0.25 * distM(a, b), 0.25 * distM(b, c));
    if (turn < FILLET_MIN_TURN_DEG || cut < 0.5) {
      out.push(b);
      continue;
    }
    const p1 = lerpToward(b, a, cut);
    const p2 = lerpToward(b, c, cut);
    out.push(p1);
    for (let s = 1; s < 4; s++) {
      const t = s / 4;
      const u = 1 - t;
      out.push([
        u * u * p1[0] + 2 * u * t * b[0] + t * t * p2[0],
        u * u * p1[1] + 2 * u * t * b[1] + t * t * p2[1],
      ]);
    }
    out.push(p2);
  }
  out.push(points[points.length - 1]!);
  return dedupe(out);
}

interface Projection {
  /** Continuous position along the polyline, in segment units. */
  pos: number;
  /** Arc length (m) from the polyline start. */
  measure: number;
  point: LngLat;
  distM: number;
}

/**
 * Project a [lon,lat] point onto a [lat,lon] pack polyline.
 * `measure` is the arc length (m) from the polyline start to the projection,
 * used to pick the shorter way along lines that loop back on themselves.
 */
function projectOnPolyline(
  p: LngLat,
  poly: [number, number][],
  cum: number[],
): Projection | null {
  if (poly.length < 2) return null;
  const kx = mPerDegLon(p[1]);
  const px = p[0] * kx;
  const py = p[1] * M_PER_DEG_LAT;
  let best: Projection | null = null;
  for (let i = 0; i < poly.length - 1; i++) {
    const ax = poly[i]![1] * kx;
    const ay = poly[i]![0] * M_PER_DEG_LAT;
    const bx = poly[i + 1]![1] * kx;
    const by = poly[i + 1]![0] * M_PER_DEG_LAT;
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = ax + t * dx;
    const qy = ay + t * dy;
    const d = Math.hypot(px - qx, py - qy);
    if (!best || d < best.distM) {
      best = {
        pos: i + t,
        measure: cum[i]! + t * (cum[i + 1]! - cum[i]!),
        point: [
          poly[i]![1] + t * (poly[i + 1]![1] - poly[i]![1]),
          poly[i]![0] + t * (poly[i + 1]![0] - poly[i]![0]),
        ],
        distM: d,
      };
    }
  }
  return best;
}

function cumulative(poly: [number, number][]): number[] {
  const cum = [0];
  for (let i = 1; i < poly.length; i++) {
    cum.push(
      cum[i - 1]! +
        haversineMeters(poly[i - 1]![0], poly[i - 1]![1], poly[i]![0], poly[i]![1]),
    );
  }
  return cum;
}

/** All local-minimum projections within tolM of the closest one. */
function candidateProjections(
  p: LngLat,
  poly: [number, number][],
  cum: number[],
  tolM: number,
): Projection[] {
  if (poly.length < 2) return [];
  const kx = mPerDegLon(p[1]);
  const px = p[0] * kx;
  const py = p[1] * M_PER_DEG_LAT;
  const per: Projection[] = [];
  for (let i = 0; i < poly.length - 1; i++) {
    const ax = poly[i]![1] * kx;
    const ay = poly[i]![0] * M_PER_DEG_LAT;
    const bx = poly[i + 1]![1] * kx;
    const by = poly[i + 1]![0] * M_PER_DEG_LAT;
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    per.push({
      pos: i + t,
      measure: cum[i]! + t * (cum[i + 1]! - cum[i]!),
      point: [
        poly[i]![1] + t * (poly[i + 1]![1] - poly[i]![1]),
        poly[i]![0] + t * (poly[i + 1]![0] - poly[i]![0]),
      ],
      distM: d,
    });
  }
  const minD = Math.min(...per.map((x) => x.distM));
  const out: Projection[] = [];
  for (let i = 0; i < per.length; i++) {
    const c = per[i]!;
    if (c.distM > minD + tolM) continue;
    const prev = per[i - 1];
    const next = per[i + 1];
    if (prev && prev.distM < c.distM) continue;
    if (next && next.distM < c.distM) continue;
    if (out.length && Math.abs(out[out.length - 1]!.measure - c.measure) < 150) continue;
    out.push(c);
  }
  return out.length ? out : [projectOnPolyline(p, poly, cum)!];
}

function trackSlice(poly: [number, number][], from: Projection, to: Projection): LngLat[] {
  const out: LngLat[] = [from.point];
  if (to.pos >= from.pos) {
    for (let k = Math.floor(from.pos) + 1; k <= Math.floor(to.pos); k++) {
      if (k > from.pos && k < to.pos) out.push([poly[k]![1], poly[k]![0]]);
    }
  } else {
    for (let k = Math.floor(from.pos); k >= Math.ceil(to.pos); k--) {
      if (k < from.pos && k > to.pos) out.push([poly[k]![1], poly[k]![0]]);
    }
    if (Number.isInteger(to.pos) && to.pos < from.pos && to.pos >= 0) {
      // projection exactly on a vertex going backwards
      const k = to.pos;
      if (k < from.pos) out.push([poly[k]![1], poly[k]![0]]);
    }
  }
  out.push(to.point);
  return out;
}

interface MatchedRoute {
  /** Polyline as [lat, lon] pairs from the transit pack. */
  polyline: [number, number][];
  /** GTFS route_color, "#RRGGBB", when the pack has one. */
  color: string | null;
  id: string;
}

function hexColor(c: string | undefined): string | null {
  if (!c) return null;
  const v = c.replace(/^#/, "").trim();
  return /^[0-9a-fA-F]{6}$/.test(v) ? "#" + v.toUpperCase() : null;
}

function matchedRoutePolylines(
  trip: TripSegment,
  pack: TransitPackIndex | null | undefined,
): MatchedRoute[] {
  const t = trip.transport;
  if (!pack || !t) return [];
  const legs = t.transit?.legs ?? [];
  if (legs.length === 0) return [];
  const out: MatchedRoute[] = [];
  if (t.mode === "subway" || t.transit?.system === "nyc-subway") {
    for (const leg of legs) {
      for (const line of leg.lines) {
        const base = line.replace(/X$/, "");
        for (const r of pack.raw.subway.routes) {
          if (r.id === line || r.id === base || r.id.replace(/X$/, "") === base) {
            if (r.id.endsWith("X")) expressPolylines.add(r.polyline);
            if (!out.some((o) => o.polyline === r.polyline)) {
              out.push({ polyline: r.polyline, color: hexColor(r.colorHex), id: r.id });
            }
          }
        }
      }
    }
  } else if (t.mode === "train") {
    const sys = t.transit?.system;
    const branches =
      sys === "lirr"
        ? pack.raw.lirr.branches
        : sys === "metro-north"
          ? pack.raw.mnr.branches
          : [...pack.raw.lirr.branches, ...pack.raw.mnr.branches];
    // The classifier names the branch it matched (e.g. "Babylon Branch");
    // put that branch first so shared trunk track takes its colour.
    const named = new Set(legs.flatMap((l) => l.lines ?? []));
    const isNamed = (b: { name?: string }) =>
      !!b.name &&
      [...named].some(
        (n) => n === b.name || n === b.name!.split(" ").slice(0, 2).join(" "),
      );
    const ordered = [...branches.filter(isNamed), ...branches.filter((b) => !isNamed(b))];
    const namedBranches = branches.filter(isNamed);
    for (const b of ordered) {
      // Commuter branch shapes are simplified differently, so a fix can sit
      // nearer another branch's shape on shared track. Colour by the branch
      // the classifier named when the matched shape runs along it.
      const owner =
        !isNamed(b) && namedBranches.length > 0
          ? namedBranches.find(
              (nb) => runsAlong(b.polyline, nb.polyline) || runsAlong(nb.polyline, b.polyline),
            )
          : undefined;
      const src = owner ?? b;
      out.push({ polyline: b.polyline, color: hexColor(src.colorHex), id: src.id });
    }
  }
  // Express variants (FX, 7X, 6X) share the local track but run the shape in
  // the opposite direction; keep only the local shape so one trip stays on
  // one polyline.
  const kept = out.filter((p) => p.polyline.length >= 2);
  const local = kept.filter(
    (p) =>
      !expressPolylines.has(p.polyline) ||
      !kept.some(
        (q) =>
          q !== p &&
          !expressPolylines.has(q.polyline) &&
          sharesTrack(p.polyline, q.polyline),
      ),
  );
  return local.length ? local : kept;
}

const expressPolylines = new WeakSet<[number, number][]>();

/**
 * True when a good share of polyline `a` lies within 300 m of polyline `b`
 * (segment distance, so differently simplified commuter shapes still match).
 */
function runsAlong(a: [number, number][], b: [number, number][]): boolean {
  if (a.length < 2 || b.length < 2) return false;
  const cumB = cumulative(b);
  const near = a.filter((v) => {
    const pr = projectOnPolyline([v[1], v[0]], b, cumB);
    return pr != null && pr.distM < 300;
  }).length;
  return near / a.length >= 0.4;
}

function sharesTrack(a: [number, number][], b: [number, number][]): boolean {
  const near = a.filter((v) =>
    b.some((w) => haversineMeters(v[0], v[1], w[0], w[1]) < 200),
  ).length;
  return near / Math.max(1, a.length) >= 0.6;
}

interface FixCandidates {
  route: number;
  cands: Projection[];
}

const CANDIDATE_TOL_M = 120;

/** Snap segments between consecutive fixes onto matched track geometry. */
/** One drawn piece of a rail trip, coloured by the route it follows. */
export interface RouteColorPiece {
  coordinates: LngLat[];
  /** "#RRGGBB" from the matched route, or null when unknown. */
  color: string | null;
  routeId: string | null;
}

function snapFixesToTrack(
  fixes: LngLat[],
  matched: MatchedRoute[],
): { coords: LngLat[]; snapped: boolean; pieces: RouteColorPiece[] } {
  const routes = matched.map((m) => m.polyline);
  if (fixes.length < 2 || routes.length === 0) return { coords: [...fixes], snapped: false, pieces: [] };
  const cums = routes.map(cumulative);
  // Per fix: the matched route it is closest to, plus every near-equally-close
  // spot on that route (a line that loops past the same area twice).
  let prevRoute: number | null = null;
  const perFix: FixCandidates[] = fixes.map((f) => {
    // Prefer the route chosen for the previous fix while it fits about as
    // well, so shared-track variants (F/FX, 7/7X) are not mixed mid-trip.
    let bestRoute = 0;
    let bestD = Infinity;
    const ds = routes.map((poly, ri) => projectOnPolyline(f, poly, cums[ri]!)?.distM ?? Infinity);
    ds.forEach((d, ri) => {
      if (d < bestD) {
        bestD = d;
        bestRoute = ri;
      }
    });
    if (prevRoute !== null && ds[prevRoute]! <= bestD + 25) bestRoute = prevRoute;
    prevRoute = bestRoute;
    return {
      route: bestRoute,
      cands: candidateProjections(f, routes[bestRoute]!, cums[bestRoute]!, CANDIDATE_TOL_M),
    };
  });
  const near = (fc: FixCandidates) =>
    fc.cands.length > 0 && Math.min(...fc.cands.map((c) => c.distM)) <= SNAP_MAX_FIX_TO_TRACK_M;

  // Transfer point between two route polylines: where they come closest.
  const transferCache = new Map<string, { pa: Projection; pb: Projection; d: number } | null>();
  const transferBetween = (ra: number, rb: number) => {
    const key = `${ra}|${rb}`;
    if (transferCache.has(key)) return transferCache.get(key)!;
    const polyA = routes[ra]!;
    const polyB = routes[rb]!;
    let bestPair: { pa: Projection; pb: Projection; d: number } | null = null;
    for (const vb of polyB) {
      const pa = projectOnPolyline([vb[1], vb[0]], polyA, cums[ra]!);
      if (pa && (!bestPair || pa.distM < bestPair.d)) {
        const pb = projectOnPolyline(pa.point, polyB, cums[rb]!)!;
        bestPair = { pa, pb, d: pa.distM };
      }
    }
    const res = bestPair && bestPair.d < 600 ? bestPair : null;
    transferCache.set(key, res);
    return res;
  };

  type State = { fc: FixCandidates; proj: Projection };
  const states: State[][] = perFix.map((fc) => fc.cands.map((proj) => ({ fc, proj })));
  const n = fixes.length;
  const segOk: boolean[] = [];
  for (let i = 1; i < n; i++) segOk.push(near(perFix[i - 1]!) && near(perFix[i]!));

  const straight = (i: number, j: number) => distM(fixes[i]!, fixes[j]!);
  const transCost = (a: State, b: State, i: number) => {
    if (!segOk[i - 1]) return straight(i - 1, i);
    if (a.fc.route === b.fc.route) return Math.abs(b.proj.measure - a.proj.measure);
    const tp = transferBetween(a.fc.route, b.fc.route);
    if (!tp) return straight(i - 1, i);
    // tp is computed for (ra, rb) = (a.route, b.route)
    return Math.abs(tp.pa.measure - a.proj.measure) + Math.abs(b.proj.measure - tp.pb.measure) + tp.d;
  };

  // Viterbi: pick the combination of projections with the shortest total ride.
  const cost: number[][] = states.map((st) => st.map(() => Infinity));
  const back: number[][] = states.map((st) => st.map(() => -1));
  cost[0] = states[0]!.map(() => 0);
  for (let i = 1; i < n; i++) {
    states[i]!.forEach((b, j) => {
      states[i - 1]!.forEach((a, k) => {
        const c = cost[i - 1]![k]! + transCost(a, b, i);
        if (c < cost[i]![j]!) {
          cost[i]![j] = c;
          back[i]![j] = k;
        }
      });
    });
  }
  let j = 0;
  cost[n - 1]!.forEach((c, idx) => {
    if (c < cost[n - 1]![j]!) j = idx;
  });
  const choice: number[] = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    choice[i] = j;
    j = back[i]![j]! >= 0 ? back[i]![j]! : 0;
  }

  const out: LngLat[] = [fixes[0]!];
  /** Route index for the segment ending at out[k] (null = straight segment). */
  const segRoute: (number | null)[] = [null];
  const push = (c: LngLat, route: number | null) => {
    out.push(c);
    segRoute.push(route);
  };
  let snapped = false;
  for (let i = 1; i < n; i++) {
    const fa = fixes[i - 1]!;
    const fb = fixes[i]!;
    const A = perFix[i - 1]!;
    const B = perFix[i]!;
    const pa = A.cands[choice[i - 1]!]!;
    const pb = B.cands[choice[i]!]!;
    if (segOk[i - 1] && distM(fa, fb) >= 30) {
      if (A.route === B.route) {
        const slice = trackSlice(routes[A.route]!, pa, pb);
        if (slice) {
          // Keep the fixes themselves as vertices: fix → track → … → track → fix.
          for (const c of slice) push(c, A.route);
          push(fb, A.route);
          snapped = true;
          continue;
        }
      } else {
        const tp = transferBetween(A.route, B.route);
        if (tp) {
          const a = trackSlice(routes[A.route]!, pa, tp.pa);
          const b = trackSlice(routes[B.route]!, tp.pb, pb);
          for (const c of a) push(c, A.route);
          // Transfer walk between the two lines: keep the arriving line colour.
          for (const c of b) push(c, B.route);
          push(fb, B.route);
          snapped = true;
          continue;
        }
      }
    }
    push(fb, null);
  }
  // Drop consecutive duplicates, keeping segment colours aligned.
  const coords: LngLat[] = [out[0]!];
  const colors: (number | null)[] = [];
  for (let k = 1; k < out.length; k++) {
    if (same(out[k]!, coords[coords.length - 1]!)) continue;
    coords.push(out[k]!);
    colors.push(segRoute[k]!);
  }
  const pieces: RouteColorPiece[] = [];
  for (let k = 0; k < colors.length; k++) {
    const ri = colors[k]!;
    const color = ri === null ? null : matched[ri]!.color;
    const routeId = ri === null ? null : matched[ri]!.id;
    const lastPiece = pieces[pieces.length - 1];
    if (lastPiece && lastPiece.color === color && lastPiece.routeId === routeId) {
      lastPiece.coordinates.push(coords[k + 1]!);
    } else {
      pieces.push({ coordinates: [coords[k]!, coords[k + 1]!], color, routeId });
    }
  }
  return { coords, snapped, pieces };
}

export function buildTripRoute(
  trip: TripSegment,
  locations: RecorderLocation[],
  stops: StopSegment[] = [],
  gaps: GapSegment[] = [],
  pack?: TransitPackIndex | null,
): TripRoute {
  const fixes = dedupe(tripFixesWithStopAnchors(trip, locations, stops, gaps));
  if (fixes.length < 2) return { coordinates: fixes, fixes, snapped: false, pieces: [] };
  const routes = matchedRoutePolylines(trip, pack === undefined ? bundledTransitPack() : pack);
  if (routes.length > 0) {
    const s = snapFixesToTrack(fixes, routes);
    if (s.snapped) return { coordinates: s.coords, fixes, snapped: true, pieces: s.pieces };
  }
  return { coordinates: roundCornersLightly(fixes), fixes, snapped: false, pieces: [] };
}
