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
import { buildTripRoute } from "@/lib/map/routeGeometry";
import type { TransitPackIndex } from "@/lib/track/transitPack";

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
  /**
   * Stops that belong to the current selection (the selected stop, or the
   * departure/arrival stops of a selected trip). When given, every other stop
   * is marked `dimmed` so the selection story stands out.
   */
  focusStopIds?: ReadonlySet<string> | null;
};

export function buildStopsGeoJson(
  stops: StopSegment[],
  options: BuildStopsOptions,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const { selectedId, hoveredId = null, placeNames = {}, focusStopIds = null } = options;
  const features: GeoJSON.Feature<GeoJSON.Point>[] = stops.map((stop, orderIndex) => {
    const dwellS = dwellSeconds(stop);
    const placeName =
      placeNames[stop.id] ?? stop.placeLabel ?? "";
    const selected = stop.id === selectedId;
    const hovered = stop.id === hoveredId;
    const related = focusStopIds != null && focusStopIds.has(stop.id);
    const dimmed = focusStopIds != null && !related;
    const pillLabel = formatStopPillLabel(
      placeName,
      dwellS,
      stop.arriveTst,
      stop.leaveTst,
    );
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
        related,
        dimmed,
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

export function buildTripsGeoJson(
  trips: TripSegment[],
  locations: RecorderLocation[],
  selectedId: string | null,
  stops: StopSegment[] = [],
  gaps: GapSegment[] = [],
  pack?: TransitPackIndex | null,
  /**
   * Trips highlighted by the current selection: the selected trip, or the
   * incoming + outgoing legs of a selected stop. Defaults to `selectedId`.
   */
  focusTripIds?: ReadonlySet<string> | null,
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const tripCount = trips.length;
  const ranked = [...trips].sort((a, b) => b.endTst - a.endTst);
  const recencyRankById = new Map(
    ranked.map((t, i) => [t.id, i] as const),
  );
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  const hasSelection = selectedId != null;
  for (const trip of trips) {
    const route = buildTripRoute(trip, locations, stops, gaps, pack);
    const coordinates = route.coordinates;
    if (coordinates.length < 2) continue;
    const selected = focusTripIds
      ? focusTripIds.has(trip.id)
      : trip.id === selectedId;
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
    const base = {
      id: trip.id,
      selected,
      recencyRank,
      lineOpacity,
      lineWidth,
      distanceM: trip.distanceM,
      durationS: Math.max(0, trip.endTst - trip.startTst),
      snapped: route.snapped,
    };
    const colored = route.snapped
      ? route.pieces.filter((pc) => pc.coordinates.length >= 2)
      : [];
    if (colored.some((pc) => pc.color)) {
      // Rail trip: one feature per run of the same matched route, each in
      // that route's official GTFS colour (selected or not).
      for (const pc of colored) {
        features.push({
          type: "Feature",
          properties: {
            ...base,
            lineColor: pc.color ?? lineColor,
            railColor: pc.color != null,
            routeId: pc.routeId,
          },
          geometry: { type: "LineString", coordinates: pc.coordinates },
        });
      }
      continue;
    }
    features.push({
      type: "Feature",
      properties: {
        ...base,
        lineColor,
        railColor: false,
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
    // Straight dotted connector between the last fix before and the first fix
    // after the "Find My off" gap (no curve away from the recorded points).
    const coordinates: [number, number][] = [
      [gap.fromLon, gap.fromLat],
      [gap.toLon, gap.toLat],
    ];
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