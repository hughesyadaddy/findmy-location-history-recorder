import { haversineMeters } from "@/lib/geo/distance";
import { formatDwellDuration } from "@/lib/time/format";
import { formatPillDate, truncatePillPlaceName } from "@/lib/map/labels";
import type { StopPlaceResult, StopSegment } from "@/types/contracts";

/** Stops whose centers are within this distance can share one place. */
export const PLACE_CLUSTER_RADIUS_M = 100;

export type StopPlaceMap = Readonly<Record<string, StopPlaceResult | undefined>>;

export type PlaceCluster = {
  /** Stable id: the earliest visit's stop id. */
  id: string;
  /** Member stop ids, oldest visit first. */
  stopIds: string[];
  lat: number;
  lon: number;
  name: string | null;
  category: StopPlaceResult["category"] | null;
  categoryLabel: string | null;
  overrideId: number | null;
  visitCount: number;
  totalDwellS: number;
  firstArriveTst: number;
  lastLeaveTst: number;
  /** Most recent visit's stop id. */
  latestStopId: string;
};

const CONFIDENCE_RANK: Record<string, number> = { high: 3, medium: 2, low: 1 };

function dwellS(stop: StopSegment): number {
  return Math.max(0, stop.leaveTst - stop.arriveTst);
}

function overrideIdOf(place: StopPlaceResult | undefined): number | null {
  if (!place || place.source !== "override") return null;
  return typeof place.overrideId === "number" ? place.overrideId : null;
}

function isAnchor(place: StopPlaceResult | undefined): boolean {
  if (!place) return false;
  const name = place.name?.trim();
  if (name === "Home" || name === "Work") return true;
  return place.source === "inferred" && place.category === "home";
}

function isTransit(place: StopPlaceResult | undefined): boolean {
  return place?.category === "transit";
}

function normName(name: string | null | undefined): string {
  return (name ?? "").trim().toLowerCase();
}

/**
 * Whether two stops can belong to the same physical place.
 * The same saved override always matches. Different saved overrides never match.
 * Otherwise the centers must be within about 100 m, and two different real
 * place names stay separate unless one of them is a transit stop or low confidence.
 */
export function stopsSharePlace(
  a: StopSegment,
  b: StopSegment,
  places: StopPlaceMap,
): boolean {
  const pa = places[a.id];
  const pb = places[b.id];
  const oa = overrideIdOf(pa);
  const ob = overrideIdOf(pb);
  if (oa != null && ob != null) return oa === ob;
  if (oa != null || ob != null) {
    // The saved name's radius did not cover the other visit.
    const saved = oa != null ? pa : pb;
    const other = oa != null ? pb : pa;
    if (normName(other?.name) && normName(other?.name) === normName(saved?.name)) {
      return haversineMeters(a.lat, a.lon, b.lat, b.lon) <= PLACE_CLUSTER_RADIUS_M;
    }
    return false;
  }
  const d = haversineMeters(a.lat, a.lon, b.lat, b.lon);
  if (d > PLACE_CLUSTER_RADIUS_M) return false;
  const na = normName(pa?.name);
  const nb = normName(pb?.name);
  if (!na || !nb || na === nb) return true;
  if (isAnchor(pa) || isAnchor(pb)) return false;
  if (isTransit(pa) !== isTransit(pb)) return true;
  if (pa?.confidence === "low" || pb?.confidence === "low") return true;
  return false;
}

function pickName(
  members: StopSegment[],
  places: StopPlaceMap,
): { name: string | null; source: StopPlaceResult | undefined } {
  const resolved = members
    .map((s) => places[s.id])
    .filter((p): p is StopPlaceResult => Boolean(p?.name?.trim()));
  if (!resolved.length) return { name: null, source: undefined };

  const override = resolved.find((p) => p.source === "override");
  if (override) return { name: override.name!.trim(), source: override };

  const anchor = resolved.find((p) => isAnchor(p));
  if (anchor) return { name: anchor.name!.trim(), source: anchor };

  const real = resolved.filter((p) => !isTransit(p));
  const pool = real.length ? real : resolved;

  type Score = {
    name: string;
    count: number;
    conf: number;
    dwell: number;
    place: StopPlaceResult;
  };
  const scores = new Map<string, Score>();
  for (const stop of members) {
    const place = places[stop.id];
    const name = place?.name?.trim();
    if (!place || !name) continue;
    if (pool !== resolved && isTransit(place)) continue;
    const key = name.toLowerCase();
    const prev = scores.get(key);
    const conf = CONFIDENCE_RANK[place.confidence] ?? 0;
    if (!prev) {
      scores.set(key, { name, count: 1, conf, dwell: dwellS(stop), place });
    } else {
      prev.count += 1;
      prev.conf = Math.max(prev.conf, conf);
      prev.dwell += dwellS(stop);
    }
  }
  const ranked = [...scores.values()].sort(
    (a, b) =>
      b.count - a.count ||
      b.conf - a.conf ||
      b.dwell - a.dwell ||
      a.name.localeCompare(b.name),
  );
  const best = ranked[0];
  return best ? { name: best.name, source: best.place } : { name: null, source: undefined };
}

/** Group visits into physical places and choose one name per place. */
export function clusterStopPlaces(
  stops: readonly StopSegment[],
  places: StopPlaceMap,
): PlaceCluster[] {
  const ordered = [...stops].sort(
    (a, b) => a.arriveTst - b.arriveTst || a.id.localeCompare(b.id),
  );
  const parent = ordered.map((_, i) => i);
  const find = (i: number): number => {
    let cur = i;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]!]!;
      cur = parent[cur]!;
    }
    return cur;
  };

  const membersOf = (root: number) => ordered.filter((_, k) => find(k) === root);

  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const rootI = find(i);
      const rootJ = find(j);
      if (rootI === rootJ) continue;
      if (!stopsSharePlace(ordered[i]!, ordered[j]!, places)) continue;
      const membersI = membersOf(rootI);
      const membersJ = membersOf(rootJ);
      const oi = overrideIdOf(places[ordered[i]!.id]);
      const sameOverride = oi != null && oi === overrideIdOf(places[ordered[j]!.id]);
      let ok = true;
      for (const a of membersI) {
        for (const b of membersJ) {
          const oa = overrideIdOf(places[a.id]);
          const ob = overrideIdOf(places[b.id]);
          if (oa != null && ob != null && oa !== ob) ok = false;
          if (!sameOverride && !stopsSharePlace(a, b, places)) ok = false;
        }
      }
      if (!sameOverride) {
        const all = [...membersI, ...membersJ];
        const lat = all.reduce((s, m) => s + m.lat, 0) / all.length;
        const lon = all.reduce((s, m) => s + m.lon, 0) / all.length;
        for (const m of all) {
          if (haversineMeters(lat, lon, m.lat, m.lon) > PLACE_CLUSTER_RADIUS_M) ok = false;
        }
      }
      if (ok) parent[rootJ] = rootI;
    }
  }

  const groups = new Map<number, StopSegment[]>();
  ordered.forEach((stop, i) => {
    const root = find(i);
    const list = groups.get(root) ?? [];
    list.push(stop);
    groups.set(root, list);
  });

  const clusters: PlaceCluster[] = [];
  for (const members of groups.values()) {
    const latest = members.reduce((a, b) => (b.arriveTst >= a.arriveTst ? b : a));
    const weight = members.reduce((s, m) => s + Math.max(1, dwellS(m)), 0);
    const lat = members.reduce((s, m) => s + m.lat * Math.max(1, dwellS(m)), 0) / weight;
    const lon = members.reduce((s, m) => s + m.lon * Math.max(1, dwellS(m)), 0) / weight;
    const picked = pickName(members, places);
    const overrideIds = members
      .map((m) => overrideIdOf(places[m.id]))
      .filter((id): id is number => id != null);
    clusters.push({
      id: members[0]!.id,
      stopIds: members.map((m) => m.id),
      lat,
      lon,
      name: picked.name,
      category: picked.source?.category ?? null,
      categoryLabel: picked.source?.categoryLabel ?? null,
      overrideId: overrideIds[0] ?? null,
      visitCount: members.length,
      totalDwellS: members.reduce((s, m) => s + dwellS(m), 0),
      firstArriveTst: Math.min(...members.map((m) => m.arriveTst)),
      lastLeaveTst: Math.max(...members.map((m) => m.leaveTst)),
      latestStopId: latest.id,
    });
  }
  return clusters.sort((a, b) => a.firstArriveTst - b.firstArriveTst);
}

/** Copy each place's chosen name onto every visit, so lists and trip labels agree. */
export function applyPlaceClusterNames(
  stops: readonly StopSegment[],
  places: Record<string, StopPlaceResult>,
): Record<string, StopPlaceResult> {
  const clusters = clusterStopPlaces(stops, places);
  const out: Record<string, StopPlaceResult> = { ...places };
  for (const cluster of clusters) {
    if (!cluster.name) continue;
    const donor =
      cluster.stopIds.map((id) => places[id]).find((p) => p?.name?.trim() === cluster.name) ??
      cluster.stopIds.map((id) => places[id]).find((p) => p);
    if (!donor) continue;
    for (const id of cluster.stopIds) {
      const current = out[id];
      if (current?.name?.trim() === cluster.name) continue;
      out[id] = {
        ...(current ?? donor),
        name: cluster.name,
        category: cluster.category ?? donor.category,
        categoryLabel: cluster.categoryLabel ?? donor.categoryLabel,
        source: donor.source === "override" ? "override" : (current?.source ?? donor.source),
        confidence: donor.confidence,
        overrideId: cluster.overrideId ?? current?.overrideId ?? null,
      };
    }
  }
  return out;
}

/**
 * Map pill for a place:
 * line 1 `Name · total time`, plus `· N visits` when there is more than one visit;
 * line 2 the date, or the date range across its visits.
 */
export function formatPlacePillLabel(cluster: PlaceCluster): string {
  const place = truncatePillPlaceName(cluster.name ?? "") || "Stop";
  const visits = cluster.visitCount > 1 ? ` · ${cluster.visitCount} visits` : "";
  const line1 = `${place} · ${formatDwellDuration(cluster.totalDwellS)}${visits}`;
  const date = formatPillDate(cluster.firstArriveTst, cluster.lastLeaveTst);
  return date ? `${line1}\n${date}` : line1;
}

/**
 * Visit selected when a place pin is clicked.
 * First click selects the latest visit; later clicks step to the next older visit,
 * and a click on the oldest visit clears the selection.
 */
export function nextPlaceVisitId(
  cluster: PlaceCluster,
  selectedId: string | null,
  stops: readonly StopSegment[],
): string | null {
  if (!selectedId || !cluster.stopIds.includes(selectedId)) return cluster.latestStopId;
  if (cluster.stopIds.length === 1) return null;
  const byTime = [...cluster.stopIds].sort((a, b) => {
    const sa = stops.find((s) => s.id === a)?.arriveTst ?? 0;
    const sb = stops.find((s) => s.id === b)?.arriveTst ?? 0;
    return sb - sa;
  });
  const idx = byTime.indexOf(selectedId);
  if (idx < 0 || idx === byTime.length - 1) return null;
  return byTime[idx + 1] ?? null;
}
