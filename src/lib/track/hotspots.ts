import type {
  HotspotCluster,
  RecorderLocation,
  StopSegment,
  TrackAnalysis,
} from "@/types/contracts";
import { haversineMeters, weightedCentroid } from "@/lib/geo/distance";
import {
  BUBBLE_RADIUS_BASE,
  BUBBLE_RADIUS_MAX,
  HEAT_MAX,
  HEAT_MIN,
  HOTSPOT_RADIUS_M,
} from "./constants";
import { filterLocations } from "./filter";
import { segmentFilteredPoints, type SegmentOptions } from "./segment";
import { enrichTripsWithTransport } from "./transportMode";
import { collapseDriftTrips } from "./driftCollapse";

export interface HotspotPresentation extends HotspotCluster {
  visitDays: number;
  heatIntensity: number;
  bubbleRadius: number;
}

export interface StopWithHotspot extends StopSegment {
  hotspotId?: string;
  visitDays?: number;
  heatIntensity?: number;
}

function localCalendarDay(tst: number): string {
  return new Date(tst * 1000).toISOString().slice(0, 10);
}

/** Log-scaled heat: soft glow at 1 day, strong at 10+ distinct days. */
export function computeHeatIntensity(visitDays: number): number {
  const days = Math.max(1, visitDays);
  const t = Math.log10(days + 1) / Math.log10(11);
  return HEAT_MIN + (HEAT_MAX - HEAT_MIN) * Math.min(1, t);
}

export function computeBubbleRadius(
  visitDays: number,
  totalDwellS: number,
): number {
  const dayFactor = Math.min(1, visitDays / 10);
  const dwellHours = totalDwellS / 3600;
  const dwellFactor = Math.min(1, Math.log10(dwellHours + 1) / 2);
  const mix = 0.55 * dayFactor + 0.45 * dwellFactor;
  return BUBBLE_RADIUS_BASE + mix * (BUBBLE_RADIUS_MAX - BUBBLE_RADIUS_BASE);
}

export function clusterStopsIntoHotspots(
  stops: StopSegment[],
): HotspotPresentation[] {
  if (stops.length === 0) return [];
  const clusters: {
    stops: StopSegment[];
    visitDays: Set<string>;
    totalDwellS: number;
    lastVisitTst: number;
  }[] = [];

  for (const s of stops) {
    let matched = false;
    for (const c of clusters) {
      const anchor = c.stops[0];
      const d = haversineMeters(anchor.lat, anchor.lon, s.lat, s.lon);
      if (d <= HOTSPOT_RADIUS_M) {
        c.stops.push(s);
        c.visitDays.add(localCalendarDay(s.arriveTst));
        c.totalDwellS += Math.max(0, s.leaveTst - s.arriveTst);
        c.lastVisitTst = Math.max(c.lastVisitTst, s.leaveTst);
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({
        stops: [s],
        visitDays: new Set([localCalendarDay(s.arriveTst)]),
        totalDwellS: Math.max(0, s.leaveTst - s.arriveTst),
        lastVisitTst: s.leaveTst,
      });
    }
  }

  return clusters.map((c, idx) => {
    const centroid = weightedCentroid(
      c.stops.map((s) => ({ lat: s.lat, lon: s.lon })),
    );
    const visitDays = c.visitDays.size;
    const visitCount = c.stops.length;
    const base: HotspotCluster = {
      id: `hotspot-${idx}-${c.lastVisitTst}`,
      lat: centroid.lat,
      lon: centroid.lon,
      visitCount,
      totalDwellS: c.totalDwellS,
      lastVisitTst: c.lastVisitTst,
    };
    return {
      ...base,
      visitDays,
      heatIntensity: computeHeatIntensity(visitDays),
      bubbleRadius: computeBubbleRadius(visitDays, c.totalDwellS),
    };
  });
}

export function buildThirtyDayHotspots(
  thirtyDayLocations: RecorderLocation[],
): HotspotPresentation[] {
  const filtered = filterLocations(thirtyDayLocations);
  const { stops } = segmentFilteredPoints(filtered);
  return clusterStopsIntoHotspots(stops);
}

export function attachHotspotsToStops(
  activeStops: StopSegment[],
  hotspots: HotspotPresentation[],
): StopWithHotspot[] {
  return activeStops.map((stop) => {
    let best: HotspotPresentation | null = null;
    let bestD = Infinity;
    for (const h of hotspots) {
      const d = haversineMeters(stop.lat, stop.lon, h.lat, h.lon);
      if (d <= HOTSPOT_RADIUS_M && d < bestD) {
        bestD = d;
        best = h;
      }
    }
    if (!best) return { ...stop };
    return {
      ...stop,
      hotspotId: best.id,
      visitDays: best.visitDays,
      heatIntensity: best.heatIntensity,
    };
  });
}

export function deviceKeyFromLocations(
  locations: RecorderLocation[],
): string {
  const first = locations[0];
  if (!first) return "";
  return `${first.username}/${first.device}`;
}

export function analyzeTrack(
  activeLocations: RecorderLocation[],
  thirtyDayLocations?: RecorderLocation[],
  segmentOptions?: SegmentOptions,
): TrackAnalysis {
  const filtered = filterLocations(activeLocations);
  const { stops, trips: rawTrips, gaps } = segmentFilteredPoints(
    filtered,
    segmentOptions,
  );
  const collapsed = collapseDriftTrips(stops, rawTrips, gaps, filtered);
  const trips = enrichTripsWithTransport(collapsed.trips, filtered);
  const sorted = [...filtered].sort((a, b) => a.tst - b.tst);
  const fromTst = sorted[0]?.tst ?? 0;
  const toTst = sorted[sorted.length - 1]?.tst ?? 0;
  const lookback =
    thirtyDayLocations ?? activeLocations;
  const hotspots = buildThirtyDayHotspots(lookback);
  return {
    deviceKey: deviceKeyFromLocations(activeLocations),
    fromTst,
    toTst,
    stops: collapsed.stops,
    trips,
    gaps,
    hotspots,
  };
}