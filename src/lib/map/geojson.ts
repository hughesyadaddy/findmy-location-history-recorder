import type {
  GapSegment,
  HotspotCluster,
  RecorderLocation,
  StopSegment,
  TrackAnalysis,
  TripSegment,
} from "@/types/contracts";
import {
  C2_INCOMING_DARK,
  C2_INCOMING_LIGHT,
  C2_OUTGOING_DARK,
  C2_OUTGOING_LIGHT,
  C2_SKY,
} from "@/lib/map/constants";
import {
  dwellHeatWeight,
  formatGapPillLabel,
  formatStopPillLabel,
  stopLabelPriority,
  truncatePillPlaceName,
  tripModeLineColor,
  tripRecencyStyle,
} from "@/lib/map/labels";
import { buildTripRoute } from "@/lib/map/routeGeometry";
import type { TransitPackIndex } from "@/lib/track/transitPack";
import { formatDurationSeconds } from "@/components/ui/avatarUtils";
import { haversineMeters } from "@/lib/geo/distance";
import {
  formatPlacePillLabel,
  type PlaceCluster,
} from "@/lib/places/stopClusters";
import { formatTripDistance } from "@/lib/track/transportMode";

export { C2_SKY as TRIP_LINE_COLOR };

const MIN_HEAT = 0.15;
const MAX_HEAT = 1;

const MIN_BUBBLE_PX = 8;
const MAX_BUBBLE_PX = 11;
const MIN_DWELL_S = 120;

export type LngLatBoundsLike = [[number, number], [number, number]];

export type StopRole = "selected" | "origin" | "destination" | "normal";
export type TripLegRole = "incoming" | "outgoing" | "selected" | "normal";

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
      label: truncatePillPlaceName(h.label ?? ""),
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
  originStopId?: string | null;
  destStopId?: string | null;
  /** When given, one pin is drawn per place instead of per visit. */
  placeClusters?: readonly PlaceCluster[] | null;
};


function buildPlacePinsGeoJson(
  _stops: StopSegment[],
  clusters: readonly PlaceCluster[],
  options: BuildStopsOptions,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const {
    selectedId,
    hoveredId = null,
    focusStopIds = null,
    originStopId = null,
    destStopId = null,
  } = options;
  const features: GeoJSON.Feature<GeoJSON.Point>[] = clusters.map((cluster, orderIndex) => {
    const ids = cluster.stopIds;
    const selected = selectedId != null && ids.includes(selectedId);
    const hovered = hoveredId != null && ids.includes(hoveredId);
    const related =
      focusStopIds != null && ids.some((id) => focusStopIds.has(id));
    const dimmed = focusStopIds != null && !related;
    let stopRole: StopRole = "normal";
    if (selected) stopRole = "selected";
    else if (originStopId && ids.includes(originStopId)) stopRole = "origin";
    else if (destStopId && ids.includes(destStopId)) stopRole = "destination";
    const dwellS = cluster.totalDwellS;
    const pillLabel = dimmed ? "" : formatPlacePillLabel(cluster);
    const clickId = cluster.latestStopId;
    return {
      type: "Feature",
      properties: {
        id: clickId,
        visitIds: ids.join(","),
        dwellS,
        dwellHeat: dwellHeatWeight(dwellS),
        visitDays: cluster.visitCount,
        bubbleRadius: selected
          ? stopBubbleRadiusFromDwell(dwellS) + 2
          : stopBubbleRadiusFromDwell(dwellS),
        selected,
        hovered,
        related,
        dimmed,
        stopRole,
        placeName: cluster.name ?? "",
        pillLabel,
        labelPriority: stopLabelPriority(dwellS, selected, hovered),
        orderIndex,
      },
      geometry: {
        type: "Point",
        coordinates: [cluster.lon, cluster.lat],
      },
    };
  });
  return { type: "FeatureCollection", features };
}

export function buildStopsGeoJson(
  stops: StopSegment[],
  options: BuildStopsOptions,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const {
    selectedId,
    hoveredId = null,
    placeNames = {},
    focusStopIds = null,
    originStopId = null,
    destStopId = null,
    placeClusters = null,
  } = options;
  const originStop = originStopId ? stops.find((s) => s.id === originStopId) : null;
  const destStop = destStopId ? stops.find((s) => s.id === destStopId) : null;
  const sameOriginAndDest =
    originStop != null &&
    destStop != null &&
    originStop.id !== destStop.id &&
    haversineMeters(originStop.lat, originStop.lon, destStop.lat, destStop.lon) <= 120;

  if (placeClusters && placeClusters.length) {
    return buildPlacePinsGeoJson(stops, placeClusters, options);
  }

  const features: GeoJSON.Feature<GeoJSON.Point>[] = stops.map((stop, orderIndex) => {
    const dwellS = dwellSeconds(stop);
    const placeName = placeNames[stop.id] ?? stop.placeLabel ?? "";
    const selected = stop.id === selectedId;
    const hovered = stop.id === hoveredId;
    const related = focusStopIds != null && focusStopIds.has(stop.id);
    const dimmed = focusStopIds != null && !related;
    let stopRole: StopRole = "normal";
    if (selected) {
      stopRole = "selected";
    } else if (originStopId && stop.id === originStopId) {
      stopRole = "origin";
    } else if (destStopId && stop.id === destStopId) {
      stopRole = "destination";
    }
    let pillLabel = "";
    if (!dimmed) {
      if (sameOriginAndDest && stop.id === destStopId && !selected) {
        // Out-and-back to the same location (e.g. Home): avoid stacked duplicate labels.
        pillLabel = "";
      } else if (sameOriginAndDest && stop.id === originStopId && !selected && placeName) {
        pillLabel = truncatePillPlaceName(placeName);
      } else {
        pillLabel = formatStopPillLabel(
          placeName,
          dwellS,
          stop.arriveTst,
          stop.leaveTst,
        );
      }
    }
    return {
      type: "Feature",
      properties: {
        id: stop.id,
        dwellS,
        dwellHeat: dwellHeatWeight(dwellS),
        visitDays: 1,
        bubbleRadius: selected
          ? stopBubbleRadiusFromDwell(dwellS) + 2
          : stopBubbleRadiusFromDwell(dwellS),
        selected,
        hovered,
        related,
        dimmed,
        stopRole,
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

export type TripLegRoles = {
  incomingTripId?: string | null;
  outgoingTripId?: string | null;
  theme?: "light" | "dark";
};

function legRoleColor(
  role: TripLegRole,
  trip: TripSegment,
  theme: "light" | "dark",
): string {
  if (role === "incoming") {
    return theme === "light" ? C2_INCOMING_LIGHT : C2_INCOMING_DARK;
  }
  if (role === "outgoing") {
    return theme === "light" ? C2_OUTGOING_LIGHT : C2_OUTGOING_DARK;
  }
  if (role === "selected") {
    return tripModeLineColor(trip.transport, C2_SKY);
  }
  return C2_SKY;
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
  legRoles?: TripLegRoles,
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const tripCount = trips.length;
  const ranked = [...trips].sort((a, b) => b.endTst - a.endTst);
  const recencyRankById = new Map(ranked.map((t, i) => [t.id, i] as const));
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  const hasSelection = selectedId != null;
  const theme = legRoles?.theme ?? "dark";
  for (const trip of trips) {
    const route = buildTripRoute(trip, locations, stops, gaps, pack);
    const coordinates = route.coordinates;
    if (coordinates.length < 2) continue;
    const selected = focusTripIds
      ? focusTripIds.has(trip.id)
      : trip.id === selectedId;
    let legRole: TripLegRole = "normal";
    if (legRoles?.incomingTripId && trip.id === legRoles.incomingTripId) {
      legRole = "incoming";
    } else if (legRoles?.outgoingTripId && trip.id === legRoles.outgoingTripId) {
      legRole = "outgoing";
    } else if (selected) {
      legRole = "selected";
    }
    const recencyRank = recencyRankById.get(trip.id) ?? 0;
    const { lineOpacity, lineWidth } = tripRecencyStyle(
      recencyRank,
      tripCount,
      selected,
      hasSelection,
    );
    const lineColor = legRoleColor(legRole, trip, theme);
    const base = {
      id: trip.id,
      selected,
      legRole,
      recencyRank,
      lineOpacity,
      lineWidth: selected ? Math.max(lineWidth, 4.5) : lineWidth,
      distanceM: trip.distanceM,
      durationS: Math.max(0, trip.endTst - trip.startTst),
      snapped: route.snapped,
    };
    const colored = route.snapped
      ? route.pieces.filter((pc) => pc.coordinates.length >= 2)
      : [];
    if (colored.some((pc) => pc.color)) {
      // Rail trip: keep official GTFS colour on the core line while preserving
      // legRole for distinct incoming/outgoing halos and floating pills.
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

function pointAlongLine(
  coords: readonly [number, number][],
  fraction: number,
): [number, number] | null {
  if (coords.length < 2) return coords[0] ?? null;
  let total = 0;
  const segLens: number[] = [];
  for (let i = 1; i < coords.length; i++) {
    const dx = coords[i]![0] - coords[i - 1]![0];
    const dy = coords[i]![1] - coords[i - 1]![1];
    const len = Math.hypot(dx, dy);
    segLens.push(len);
    total += len;
  }
  if (total <= 0) return coords[0]!;
  const target = total * Math.max(0, Math.min(1, fraction));
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i]!;
    if (acc + len >= target && len > 0) {
      const t = (target - acc) / len;
      const a = coords[i]!;
      const b = coords[i + 1]!;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    acc += len;
  }
  return coords[coords.length - 1]!;
}

function modeShortLabel(trip: TripSegment): string {
  const t = trip.transport;
  if (!t) return "Trip";
  if (t.mode === "subway" && t.transit?.legs?.[0]?.lines?.[0]) {
    return `${t.transit.legs[0].lines[0]} Train`;
  }
  if (t.mode === "car") return "Driving";
  if (t.mode === "walk") return "Walking";
  if (t.mode === "subway") return "Subway";
  if (t.mode === "train") return "Train";
  if (t.mode === "plane") return "Flight";
  return t.label || "Trip";
}

/**
 * Floating map pills for focused trip legs so incoming ("IN") and outgoing
 * ("OUT") routes read at a glance right on the map.
 */
export function buildLegPillsGeoJson(
  trips: TripSegment[],
  locations: RecorderLocation[],
  stops: StopSegment[],
  gaps: GapSegment[],
  pack: TransitPackIndex | null | undefined,
  options: {
    selectedStop?: StopSegment | null;
    incomingTrip?: TripSegment | null;
    outgoingTrip?: TripSegment | null;
    selectedTrip?: TripSegment | null;
  },
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const features: GeoJSON.Feature<GeoJSON.Point>[] = [];

  const pushLeg = (
    trip: TripSegment,
    legRole: TripLegRole,
    fraction: number,
    durationOverrideS?: number,
  ) => {
    const route = buildTripRoute(trip, locations, stops, gaps, pack);
    if (route.coordinates.length < 2) return;
    const pt = pointAlongLine(route.coordinates, fraction);
    if (!pt) return;
    const durS =
      durationOverrideS != null
        ? Math.max(0, durationOverrideS)
        : Math.max(0, trip.endTst - trip.startTst);
    const mode = modeShortLabel(trip);
    const prefix =
      legRole === "incoming" ? "IN · " : legRole === "outgoing" ? "OUT · " : "";
    const extraDist =
      legRole === "selected" ? ` · ${formatTripDistance(trip.distanceM)}` : "";
    const label = `${prefix}${mode} · ${formatDurationSeconds(durS)}${extraDist}`;
    features.push({
      type: "Feature",
      properties: {
        id: `pill-${trip.id}-${legRole}`,
        tripId: trip.id,
        legRole,
        label,
      },
      geometry: { type: "Point", coordinates: pt },
    });
  };

  if (options.selectedStop) {
    const inDist = options.incomingTrip?.distanceM ?? 0;
    const outDist = options.outgoingTrip?.distanceM ?? 0;
    const skipMicroIn = Boolean(options.outgoingTrip) && inDist < 450 && outDist > 2000;
    const skipMicroOut = Boolean(options.incomingTrip) && outDist < 450 && inDist > 2000;
    if (options.incomingTrip && !skipMicroIn) {
      pushLeg(
        options.incomingTrip,
        "incoming",
        0.38,
        options.selectedStop.arriveTst - options.incomingTrip.startTst,
      );
    }
    if (options.outgoingTrip && !skipMicroOut) {
      const start = Math.min(
        options.selectedStop.leaveTst,
        options.outgoingTrip.startTst,
      );
      pushLeg(
        options.outgoingTrip,
        "outgoing",
        0.62,
        options.outgoingTrip.endTst - start,
      );
    }
  } else if (options.selectedTrip) {
    pushLeg(options.selectedTrip, "selected", 0.5);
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

export function gapBounds(gap: GapSegment): LngLatBoundsLike | null {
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
