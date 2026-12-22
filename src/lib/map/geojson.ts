import type {
  GapSegment,
  HotspotCluster,
  RecorderLocation,
  StopSegment,
  TrackAnalysis,
  TripSegment,
} from "@/types/contracts";
import { C2_SKY } from "@/lib/map/constants";
import {
  dwellHeatWeight,
  formatGapPillLabel,
  formatStopPillLabel,
  stopLabelPriority,
  tripModeLineColor,
  tripRecencyStyle,
} from "@/lib/map/labels";
import {
  coordinatesNearlyCollinear,
  smoothLineCoordinates,
} from "@/lib/map/smooth";

export { C2_SKY as TRIP_LINE_COLOR };

const MIN_HEAT = 0.15;
const MAX_HEAT = 1;

const MIN_BUBBLE_PX = 8;
const MAX_BUBBLE_PX = 11;
const MIN_DWELL_S = 120;

export type LngLatBoundsLike = [[number, number], [number, number]];

/**
 * Maps visit frequency to soft halo intensity (`0.15` … `1.0`).
 */
export function heatIntensityFromVisits(
  visitCount: number,
  maxVisits: number,
): number {
  if (visitCount <= 0 || maxVisits <= 0) return MIN_HEAT;
  const t = Math.min(1, visitCount / maxVisits);
  return MIN_HEAT + t * (MAX_HEAT - MIN_HEAT);
}

/**
 * Stop bubble radius in screen pixels from dwell duration.
 */
export function stopBubbleRadiusFromDwell(dwellS: number): number {
  const clamped = Math.max(MIN_DWELL_S, dwellS);
  const hours = clamped / 3600;
  const scale = Math.log1p(hours) / Math.log1p(8);
  return MIN_BUBBLE_PX + scale * (MAX_BUBBLE_PX - MIN_BUBBLE_PX);
}

export function dwellSeconds(stop: StopSegment): number {
  return Math.max(0, stop.leaveTst - stop.arriveTst);
}

export function heatWeightFromHotspot(
  hotspot: HotspotCluster,
  maxVisits: number,
): number {
  const visitT = Math.min(1, hotspot.visitCount / Math.max(1, maxVisits));
  const dwellT = dwellHeatWeight(hotspot.totalDwellS);
  return 0.14 + visitT * 0.38 + dwellT * 0.48;
}

export function dwellHeatWeightFromSeconds(dwellS: number): number {
  return dwellHeatWeight(dwellS);
}

export function buildHotspotsGeoJson(
  hotspots: HotspotCluster[],
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const maxVisits = Math.max(1, ...hotspots.map((h) => h.visitCount));
  const features: GeoJSON.Feature<GeoJSON.Point>[] = hotspots.map((h) => ({
    type: "Feature",
    properties: {
      id: h.id,
      heatIntensity: heatIntensityFromVisits(h.visitCount, maxVisits),
      heatWeight: heatWeightFromHotspot(h, maxVisits),
      visitDays: Math.min(30, h.visitCount),
      visitCount: h.visitCount,
      totalDwellS: h.totalDwellS,
      label: h.label ?? "",
    },
    geometry: {
      type: "Point",
      coordinates: [h.lon, h.lat],
    },
  }));
  return { type: "FeatureCollection", features };
}

export type BuildStopsOptions = {
  selectedId: string | null;
  hoveredId?: string | null;
  placeNames?: Record<string, string>;
};

export function buildStopsGeoJson(
  stops: StopSegment[],
  options: BuildStopsOptions,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const { selectedId, hoveredId = null, placeNames = {} } = options;
  const features: GeoJSON.Feature<GeoJSON.Point>[] = stops.map((stop, orderIndex) => {
    const dwellS = dwellSeconds(stop);
    const placeName =
      placeNames[stop.id] ?? stop.placeLabel ?? "";
    const selected = stop.id === selectedId;
    const hovered = stop.id === hoveredId;
    const pillLabel = formatStopPillLabel(placeName, dwellS);
    return {
      type: "Feature",
      properties: {
        id: stop.id,
        dwellS,
        dwellHeat: dwellHeatWeight(dwellS),
        visitDays: 1,
        bubbleRadius: stopBubbleRadiusFromDwell(dwellS),
        selected,
        hovered,
        placeName,
        pillLabel,
        labelPriority: stopLabelPriority(dwellS, selected, hovered),
        orderIndex,
      },
      geometry: {
        type: "Point",
        coordinates: [stop.lon, stop.lat],
      },
    };
  });
  return { type: "FeatureCollection", features };
}

function tripCoordinates(
  trip: TripSegment,
  locations: RecorderLocation[],
): [number, number][] {
  const onTrip = locations
    .filter((l) => l.tst >= trip.startTst && l.tst <= trip.endTst)
    .sort((a, b) => a.tst - b.tst);
  if (onTrip.length >= 2) {
    return onTrip.map((p) => [p.lon, p.lat]);
  }
  if (onTrip.length === 1) {
    const p = onTrip[0]!;
    return [
      [p.lon, p.lat],
      [p.lon, p.lat],
    ];
  }
  return [];
}

function coordPairEqual(a: [number, number], b: [number, number]): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/** True when a gap lies entirely in [fromTst, toTst] — do not bridge with solid trip lines. */
function gapFallsBetween(
  gaps: GapSegment[],
  fromTst: number,
  toTst: number,
): boolean {
  return gaps.some(
    (g) => g.startTst >= fromTst && g.endTst <= toTst,
  );
}

function precedingStopForTrip(
  sortedStops: StopSegment[],
  tripStartTst: number,
): StopSegment | undefined {
  let best: StopSegment | undefined;
  for (const stop of sortedStops) {
    if (stop.leaveTst <= tripStartTst) {
      if (!best || stop.leaveTst > best.leaveTst) best = stop;
    }
  }
  return best;
}

function followingStopForTrip(
  sortedStops: StopSegment[],
  tripEndTst: number,
): StopSegment | undefined {
  let best: StopSegment | undefined;
  for (const stop of sortedStops) {
    if (stop.arriveTst >= tripEndTst) {
      if (!best || stop.arriveTst < best.arriveTst) best = stop;
    }
  }
  return best;
}

function anchorTripToStops(
  coordinates: [number, number][],
  trip: TripSegment,
  sortedStops: StopSegment[],
  gaps: GapSegment[],
): [number, number][] {
  if (coordinates.length < 2) return coordinates;

  let coords = coordinates;

  const departure = precedingStopForTrip(sortedStops, trip.startTst);
  if (
    departure &&
    !gapFallsBetween(gaps, departure.leaveTst, trip.startTst)
  ) {
    const anchor: [number, number] = [departure.lon, departure.lat];
    if (!coordPairEqual(coords[0]!, anchor)) {
      coords = [anchor, ...coords];
    }
  }

  const arrival = followingStopForTrip(sortedStops, trip.endTst);
  if (
    arrival &&
    !gapFallsBetween(gaps, trip.endTst, arrival.arriveTst)
  ) {
    const anchor: [number, number] = [arrival.lon, arrival.lat];
    const last = coords[coords.length - 1]!;
    if (!coordPairEqual(last, anchor)) {
      coords = [...coords, anchor];
    }
  }

  return coords;
}

function tripCorridorKey(a: [number, number], b: [number, number]): string {
  const p1 = `${a[0].toFixed(5)},${a[1].toFixed(5)}`;
  const p2 = `${b[0].toFixed(5)},${b[1].toFixed(5)}`;
  return p1 < p2 ? `${p1}|${p2}` : `${p2}|${p1}`;
}

export function buildTripsGeoJson(
  trips: TripSegment[],
  locations: RecorderLocation[],
  selectedId: string | null,
  stops: StopSegment[] = [],
  gaps: GapSegment[] = [],
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const sortedStops = [...stops].sort((a, b) => a.arriveTst - b.arriveTst);
  const tripCount = trips.length;
  const ranked = [...trips].sort((a, b) => b.endTst - a.endTst);
  const recencyRankById = new Map(
    ranked.map((t, i) => [t.id, i] as const),
  );
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  const hasSelection = selectedId != null;
  const corridorFan = new Map<string, number>();
  for (const trip of trips) {
    const raw = tripCoordinates(trip, locations);
    const anchored = anchorTripToStops(raw, trip, sortedStops, gaps);
    if (anchored.length < 2) continue;
    const start = anchored[0]!;
    const end = anchored[anchored.length - 1]!;
    const sparseArc =
      anchored.length === 2 || coordinatesNearlyCollinear(anchored);
    const fanIndex = sparseArc
      ? (() => {
          const key = tripCorridorKey(start, end);
          const index = corridorFan.get(key) ?? 0;
          corridorFan.set(key, index + 1);
          return index;
        })()
      : 0;
    const coordinates = smoothLineCoordinates(anchored, 8, {
      fanIndex: sparseArc ? fanIndex : 0,
    });
    const selected = trip.id === selectedId;
    const recencyRank = recencyRankById.get(trip.id) ?? 0;
    const { lineOpacity, lineWidth } = tripRecencyStyle(
      recencyRank,
      tripCount,
      selected,
      hasSelection,
    );
    const lineColor = selected
      ? tripModeLineColor(trip.transport, C2_SKY)
      : C2_SKY;
    features.push({
      type: "Feature",
      properties: {
        id: trip.id,
        selected,
        recencyRank,
        lineOpacity,
        lineWidth,
        distanceM: trip.distanceM,
        durationS: Math.max(0, trip.endTst - trip.startTst),
        lineColor,
      },
      geometry: {
        type: "LineString",
        coordinates,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

/** Ensures trip collections only contain LineStrings (no route dot markers). */
export function tripGeoJsonHasOnlyLineFeatures(
  collection: GeoJSON.FeatureCollection,
): boolean {
  return collection.features.every(
    (f) => f.geometry.type === "LineString" && f.geometry.coordinates.length >= 2,
  );
}

export function buildBreadcrumbsGeoJson(
  locations: RecorderLocation[],
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const features: GeoJSON.Feature<GeoJSON.Point>[] = locations.map((p) => ({
    type: "Feature",
    properties: {
      tst: p.tst,
      acc: p.acc ?? null,
      id: `bc-${p.tst}`,
    },
    geometry: {
      type: "Point",
      coordinates: [p.lon, p.lat],
    },
  }));
  return { type: "FeatureCollection", features };
}

const GAP_DRAW_MIN_M = 50;

export function buildGapsGeoJson(
  gaps: GapSegment[],
  selectedId: string | null,
  gapLineColor: string,
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  for (const gap of gaps) {
    if (gap.movedM <= GAP_DRAW_MIN_M) continue;
    const coordinates = smoothLineCoordinates(
      [
        [gap.fromLon, gap.fromLat],
        [gap.toLon, gap.toLat],
      ],
      8,
    );
    features.push({
      type: "Feature",
      properties: {
        id: gap.id,
        selected: gap.id === selectedId,
        movedM: gap.movedM,
        durationS: gap.durationS,
        gapLabel: formatGapPillLabel(gap.durationS),
        lineColor: gapLineColor,
      },
      geometry: {
        type: "LineString",
        coordinates,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

export function gapBounds(
  gap: GapSegment,
): LngLatBoundsLike | null {
  const west = Math.min(gap.fromLon, gap.toLon);
  const east = Math.max(gap.fromLon, gap.toLon);
  const south = Math.min(gap.fromLat, gap.toLat);
  const north = Math.max(gap.fromLat, gap.toLat);
  if (west === east && south === north) {
    const pad = 0.003;
    return [
      [west - pad, south - pad],
      [east + pad, north + pad],
    ];
  }
  return [
    [west, south],
    [east, north],
  ];
}

export function computeAnalysisBounds(
  analysis: TrackAnalysis | null,
  locations: RecorderLocation[],
): LngLatBoundsLike | null {
  const coords: [number, number][] = [];
  if (analysis) {
    for (const s of analysis.stops) {
      coords.push([s.lon, s.lat]);
    }
    for (const h of analysis.hotspots) {
      coords.push([h.lon, h.lat]);
    }
  }
  for (const l of locations) {
    coords.push([l.lon, l.lat]);
  }
  if (coords.length === 0) return null;

  let west = coords[0]![0];
  let east = coords[0]![0];
  let south = coords[0]![1];
  let north = coords[0]![1];
  for (const [lon, lat] of coords) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  if (west === east && south === north) {
    const pad = 0.002;
    return [
      [west - pad, south - pad],
      [east + pad, north + pad],
    ];
  }
  return [
    [west, south],
    [east, north],
  ];
}