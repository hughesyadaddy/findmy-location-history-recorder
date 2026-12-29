"use client";

import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Supercluster from "supercluster";
import type {
  GapSegment,
  RecorderLocation,
  TrackerMapHandle,
  TrackerMapProps,
} from "@/types/contracts";
import { detectMockMode, isMockEnabled } from "@/lib/config";
import { createMap } from "@/lib/map/createMap";
import { LAYER } from "@/lib/map/constants";
import {
  buildBreadcrumbsGeoJson,
  buildGapsGeoJson,
  buildHotspotsGeoJson,
  buildLegPillsGeoJson,
  buildStopsGeoJson,
  buildTripsGeoJson,
  computeAnalysisBounds,
  gapBounds,
} from "@/lib/map/geojson";
import { faceDataUrl, initialsFromName } from "@/components/ui/avatarUtils";
import { suppressOverviewPersonMarkers } from "@/components/map/overviewMarkers";
import {
  nextPlaceVisitId,
  type PlaceCluster,
} from "@/lib/places/stopClusters";
import { selectBreadcrumbPoints } from "@/components/map/pingAvatars";
import { selectionFocus } from "@/lib/track/selectionFocus";
import {
  createCameraControllerState,
  decideCameraAction,
  isPointInVisibleViewport,
  markUserCameraInteraction,
  requestExplicitFitAll,
  resolveSelection,
  type CameraControllerState,
} from "@/lib/map/cameraController";
import { arrivalStopForTrip, departureStopForTrip } from "@/lib/map/routeGeometry";
import {
  boundsForTripFocus,
  coordinatesForTripFocus,
  maxZoomForTripDistance,
} from "@/components/map/tripMapFocus";
import { mapFitPadding } from "@/lib/map/fitPadding";
import {
  clearHistoryGeoJson,
  syncHistoryGeoJson,
} from "@/lib/map/historyLayers";
import { mapColorsForTheme } from "@/lib/map/mapColors";
import { applyBasemapTone } from "@/lib/map/basemapTone";
import {
  captureMapCamera,
  restoreMapCamera,
  whenStyleReady,
} from "@/lib/map/mapStyleReady";
import { resolveBasemapStyle } from "@/lib/map/style";

function personKey(loc: RecorderLocation): string {
  return `${loc.username}/${loc.device}`;
}

function displayName(loc: RecorderLocation): string {
  return loc.name?.trim() || `${loc.username}/${loc.device}`;
}

function isLocationFresh(tst: number): boolean {
  return Date.now() / 1000 - tst < 300;
}

type PinProps = {
  cluster: boolean;
  personKey?: string;
  name?: string;
  face?: string;
  fresh?: boolean;
};

type SpreadLoc = RecorderLocation & { displayLat: number; displayLon: number };

function spreadCoincident(locations: RecorderLocation[]): SpreadLoc[] {
  const groups = new Map<string, RecorderLocation[]>();
  for (const loc of locations) {
    const key = `${loc.lat.toFixed(5)},${loc.lon.toFixed(5)}`;
    const list = groups.get(key) ?? [];
    list.push(loc);
    groups.set(key, list);
  }
  const out: SpreadLoc[] = [];
  for (const group of groups.values()) {
    const n = group.length;
    group.forEach((loc, i) => {
      if (n === 1) {
        out.push({ ...loc, displayLat: loc.lat, displayLon: loc.lon });
        return;
      }
      const angle = (2 * Math.PI * i) / n;
      const meters = 14;
      const dLat = (meters / 111_320) * Math.cos(angle);
      const dLon =
        (meters / (111_320 * Math.cos((loc.lat * Math.PI) / 180))) *
        Math.sin(angle);
      out.push({
        ...loc,
        displayLat: loc.lat + dLat,
        displayLon: loc.lon + dLon,
      });
    });
  }
  return out;
}

export type FmtMapDebug = {
  tripLineColor: string;
  getLayerIds: () => string[];
  hasHotspotLayer: () => boolean;
  hasTripLineLayer: () => boolean;
  hasBreadcrumbLayer: () => boolean;
  hasHeatmapLayer: () => boolean;
  getSources: () => string[];
};

declare global {
  interface Window {
    __FMT_MAP_DEBUG__?: FmtMapDebug;
    __fmtMapInstance?: maplibregl.Map;
  }
}

export function TrackerMap({
  locations,
  selectedKey,
  onSelect,
  mapRef,
  historyMode,
  analysis,
  selectedTimelineId,
  selectionIntent,
  historyFitKey: historyFitKeyProp,
  onTimelineSelect,
  mobileSheetHeightPx = 0,
  mobileLayout = false,
  onMobileMapBackgroundTap,
  onMobileHistoryFeatureTap,
  onMobileLiveMarkerTap,
  onMobileMapUserGesture,
  resolvedTheme,
  hudInsets,
  stopPlaceNames = {},
  placeClusters = null,
  showGpsPings = false,
}: TrackerMapProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const mapInstance = useRef<maplibregl.Map | null>(null);
    const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
    const [clusterZoom, setClusterZoom] = useState(10);
    const [hoveredStopId, setHoveredStopId] = useState<string | null>(null);
    const [mapReady, setMapReady] = useState(false);
    const isProgrammaticMoveRef = useRef(false);
    const programmaticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );

    const mobileLayoutRef = useRef(mobileLayout);
    const onMobileMapBackgroundTapRef = useRef(onMobileMapBackgroundTap);
    const onMobileHistoryFeatureTapRef = useRef(onMobileHistoryFeatureTap);
    const onMobileLiveMarkerTapRef = useRef(onMobileLiveMarkerTap);
    const onMobileMapUserGestureRef = useRef(onMobileMapUserGesture);
    const onTimelineSelectRef = useRef(onTimelineSelect);

    useEffect(() => {
      mobileLayoutRef.current = mobileLayout;
      onMobileMapBackgroundTapRef.current = onMobileMapBackgroundTap;
      onMobileHistoryFeatureTapRef.current = onMobileHistoryFeatureTap;
      onMobileLiveMarkerTapRef.current = onMobileLiveMarkerTap;
      onMobileMapUserGestureRef.current = onMobileMapUserGesture;
      onTimelineSelectRef.current = onTimelineSelect;
    }, [
      mobileLayout,
      onMobileMapBackgroundTap,
      onMobileHistoryFeatureTap,
      onMobileLiveMarkerTap,
      onMobileMapUserGesture,
      onTimelineSelect,
    ]);

    const historyFeatureClickAtRef = useRef(0);
    const selectedTimelineIdRef = useRef<string | null>(selectedTimelineId);
    const analysisStopsRef = useRef(analysis?.stops ?? []);
    useEffect(() => {
      selectedTimelineIdRef.current = selectedTimelineId;
    }, [selectedTimelineId]);
    useEffect(() => {
      analysisStopsRef.current = analysis?.stops ?? [];
    }, [analysis]);

    /** Trips whose recorded pings are shown: the selected trip, or both legs of a selected stop. */
    const focusTrips = useMemo(() => {
      if (!analysis || !selectedTimelineId) return [];
      const trip = analysis.trips.find((t) => t.id === selectedTimelineId);
      if (trip) return [trip];
      const focus = selectionFocus(analysis, selectedTimelineId);
      if (focus?.kind !== "stop") return [];
      return [focus.incomingTrip, focus.outgoingTrip].filter(
        (t): t is NonNullable<typeof t> => t != null,
      );
    }, [analysis, selectedTimelineId]);
    const cameraStateRef = useRef<CameraControllerState>(createCameraControllerState());
    const lastDragEndAtRef = useRef(0);
    const pointerDownRef = useRef<{ x: number; y: number } | null>(null);

    const visibleLocations = useMemo(() => {
      if (historyMode && selectedKey) {
        return locations.filter((p) => personKey(p) === selectedKey);
      }
      return locations;
    }, [locations, historyMode, selectedKey]);

    const spread = useMemo(
      () => spreadCoincident(visibleLocations),
      [visibleLocations],
    );

    const historyLocations = useMemo(() => {
      if (!historyMode || !selectedKey) return [];
      return locations.filter((p) => personKey(p) === selectedKey);
    }, [locations, historyMode, selectedKey]);
    const analysisRef = useRef(analysis);
    const historyLocationsRef = useRef(historyLocations);
    useEffect(() => {
      analysisRef.current = analysis;
      historyLocationsRef.current = historyLocations;
    }, [analysis, historyLocations]);

    const selectPersonFromMap = useCallback(
      (key: string) => {
        onSelect(key);
        if (mobileLayoutRef.current) {
          onMobileLiveMarkerTapRef.current?.();
        }
      },
      [onSelect],
    );

    const mapColors = useMemo(
      () => mapColorsForTheme(resolvedTheme),
      [resolvedTheme],
    );
    const mapColorsRef = useRef(mapColors);
    useEffect(() => {
      mapColorsRef.current = mapColors;
    }, [mapColors]);

    const [styleVersion, setStyleVersion] = useState(0);

    const getPadding = useCallback(
      (map?: maplibregl.Map | null) => {
        const inset = {
          top: hudInsets?.top ?? 0,
          bottom: mobileLayout
            ? Math.max(hudInsets?.bottom ?? 0, mobileSheetHeightPx)
            : (hudInsets?.bottom ?? 0),
          left: hudInsets?.left ?? 0,
          right: hudInsets?.right ?? 0,
        };
        const canvas = map?.getCanvas();
        const size =
          canvas && canvas.width > 0 && canvas.height > 0
            ? { width: canvas.width, height: canvas.height }
            : undefined;
        return mapFitPadding(inset, size);
      },
      [hudInsets, mobileLayout, mobileSheetHeightPx],
    );

    const getPaddingRef = useRef(getPadding);
    useEffect(() => {
      getPaddingRef.current = getPadding;
    }, [getPadding]);

    const historySyncCleanupRef = useRef<(() => void) | null>(null);

    const runProgrammaticCamera = useCallback((fn: () => void) => {
      isProgrammaticMoveRef.current = true;
      if (programmaticTimerRef.current) {
        clearTimeout(programmaticTimerRef.current);
      }
      fn();
      programmaticTimerRef.current = setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 1200);
    }, []);

    const flyToLonLat = useCallback(
      (lon: number, lat: number, z = 14) => {
        const map = mapInstance.current;
        if (!map) return;
        runProgrammaticCamera(() => {
          map.flyTo({
            center: [lon, lat],
            zoom: z,
            duration: 1200,
            essential: true,
            padding: getPadding(map),
          });
        });
      },
      [getPadding, runProgrammaticCamera],
    );

    const fitAllImpl = useCallback(() => {
      const map = mapInstance.current;
      if (!map) return;
      const locs: SpreadLoc[] = spread.length
        ? spread
        : locations.map((l) => ({
            ...l,
            displayLat: l.lat,
            displayLon: l.lon,
          }));
      if (!locs.length) return;
      if (locs.length === 1) {
        flyToLonLat(locs[0]!.displayLon, locs[0]!.displayLat, 13);
        return;
      }
      const bounds = new maplibregl.LngLatBounds();
      locs.forEach((l) => bounds.extend([l.displayLon, l.displayLat]));
      runProgrammaticCamera(() => {
        map.fitBounds(bounds, {
          padding: getPadding(map),
          maxZoom: 12,
          duration: 900,
        });
      });
    }, [flyToLonLat, getPadding, locations, runProgrammaticCamera, spread]);

    const flyToPerson = useCallback(
      (key: string) => {
        const spreadLoc = spread.find((s) => personKey(s) === key);
        if (spreadLoc) {
          flyToLonLat(spreadLoc.displayLon, spreadLoc.displayLat, 14);
          return;
        }
        const loc = locations.find((s) => personKey(s) === key);
        if (loc) flyToLonLat(loc.lon, loc.lat, 14);
      },
      [flyToLonLat, locations, spread],
    );

    const flyToStop = useCallback(
      (lat: number, lon: number) => {
        flyToLonLat(lon, lat, 15.5);
      },
      [flyToLonLat],
    );

    const flyToGap = useCallback(
      (gap: GapSegment) => {
        const map = mapInstance.current;
        if (!map) return;
        const bounds = gapBounds(gap);
        if (!bounds) return;
        const b = new maplibregl.LngLatBounds(bounds[0], bounds[1]);
        runProgrammaticCamera(() => {
          map.fitBounds(b, {
            padding: getPadding(map),
            maxZoom: 14,
            duration: 900,
          });
        });
      },
      [getPadding, runProgrammaticCamera],
    );

    const flyToTrip = useCallback(
      (tripId: string) => {
        const map = mapInstance.current;
        if (!map || !analysis) return;
        const trip = analysis.trips.find((t) => t.id === tripId);
        if (!trip) return;
        const bounds = boundsForTripFocus(
          trip,
          historyLocations,
          analysis.stops,
          analysis.gaps,
        );
        if (!bounds) return;
        const b = new maplibregl.LngLatBounds(bounds[0], bounds[1]);
        runProgrammaticCamera(() => {
          map.fitBounds(b, {
            padding: getPaddingRef.current(map),
            maxZoom: maxZoomForTripDistance(trip.distanceM),
            duration: 900,
          });
        });
      },
      [analysis, historyLocations, runProgrammaticCamera],
    );

    const flyToStopContext = useCallback(
      (stopId: string) => {
        const map = mapInstance.current;
        if (!map || !analysis) return;
        const stop = analysis.stops.find((x) => x.id === stopId);
        if (!stop) return;
        const focus = selectionFocus(analysis, stopId);
        const coords: [number, number][] = [[stop.lon, stop.lat]];
        if (focus?.kind === "stop") {
          for (const t of [focus.incomingTrip, focus.outgoingTrip]) {
            if (!t) continue;
            coords.push(
              ...coordinatesForTripFocus(
                t,
                historyLocations,
                analysis.stops,
                analysis.gaps,
              ),
            );
          }
        }
        if (coords.length === 1) {
          flyToLonLat(stop.lon, stop.lat, 15.5);
          return;
        }
        const b = new maplibregl.LngLatBounds(coords[0]!, coords[0]!);
        coords.forEach((c) => b.extend(c));
        runProgrammaticCamera(() => {
          map.fitBounds(b, {
            padding: getPaddingRef.current(map),
            maxZoom: 15,
            duration: 900,
          });
        });
      },
      [analysis, flyToLonLat, historyLocations, runProgrammaticCamera],
    );

    const fitHistory = useCallback(() => {
      const map = mapInstance.current;
      const curAnalysis = analysisRef.current;
      const curLocs = historyLocationsRef.current;
      if (!map || !curAnalysis) {
        fitAllImpl();
        return;
      }
      const bounds = computeAnalysisBounds(curAnalysis, curLocs);
      if (!bounds) return;
      const { nextState } = requestExplicitFitAll(
        cameraStateRef.current,
        historyFitKeyProp ?? null,
      );
      cameraStateRef.current = nextState;
      runProgrammaticCamera(() => {
        map.fitBounds(bounds, {
          padding: getPaddingRef.current(map),
          maxZoom: 14,
          duration: 700,
        });
      });
    }, [fitAllImpl, historyFitKeyProp, runProgrammaticCamera]);

    const fitAllOrHistory = useCallback(() => {
      if (historyMode && analysisRef.current) {
        fitHistory();
        return;
      }
      fitAllImpl();
    }, [fitAllImpl, fitHistory, historyMode]);

    useEffect(() => {
      const handle: TrackerMapHandle = {
        fitAll: fitAllOrHistory,
        flyToPerson,
        flyToStop,
        flyToGap,
        flyToTrip,
        flyToStopContext,
        fitHistory,
      };
      if (mapRef) mapRef.current = handle;
      return () => {
        if (mapRef?.current === handle) mapRef.current = null;
      };
    }, [
      mapRef,
      fitAllOrHistory,
      flyToPerson,
      flyToStop,
      flyToGap,
      flyToTrip,
      flyToStopContext,
      fitHistory,
    ]);

    const index = useMemo(() => {
      const sc = new Supercluster<PinProps, PinProps>({
        radius: 60,
        maxZoom: 18,
      });
      if (historyMode && selectedKey) {
        sc.load([]);
        return sc;
      }
      const points = spread.map((loc) => ({
        type: "Feature" as const,
        properties: {
          cluster: false,
          personKey: personKey(loc),
          name: displayName(loc),
          face: loc.face,
          fresh: isLocationFresh(loc.tst),
        },
        geometry: {
          type: "Point" as const,
          coordinates: [loc.displayLon, loc.displayLat],
        },
      }));
      sc.load(points);
      return sc;
    }, [spread, historyMode, selectedKey]);

    const installDebugHook = useCallback((map: maplibregl.Map) => {
      if (!detectMockMode() && !isMockEnabled()) return;
      const colors = mapColorsRef.current;
      const debug: FmtMapDebug = {
        tripLineColor: colors.route,
        getLayerIds: () => map.getStyle().layers?.map((l) => l.id) ?? [],
        hasHotspotLayer: () => Boolean(map.getLayer(LAYER.hotspotsHeatmap)),
        hasHeatmapLayer: () => Boolean(map.getLayer(LAYER.hotspotsHeatmap)),
        hasTripLineLayer: () => Boolean(map.getLayer(LAYER.tripsLine)),
        hasBreadcrumbLayer: () => Boolean(map.getLayer(LAYER.breadcrumbs)),
        getSources: () => Object.keys(map.getStyle().sources ?? {}),
      };
      window.__FMT_MAP_DEBUG__ = debug;
    }, []);

    const themeOnMapRef = useRef<typeof resolvedTheme | null>(null);
    const initialThemeRef = useRef(resolvedTheme);

    useEffect(() => {
      if (!containerRef.current || mapInstance.current) return;
      let cancelled = false;
      void createMap(containerRef.current, initialThemeRef.current).then((map) => {
        if (cancelled) {
          map.remove();
          return;
        }
        mapInstance.current = map;
        window.__fmtMapInstance = map;
        installDebugHook(map);
        setMapReady(true);
        const syncZoom = () =>
          setClusterZoom(Math.floor(map.getZoom()));
        map.on("zoomend", syncZoom);
        map.on("moveend", syncZoom);
        map.on("moveend", () => {
          if (isProgrammaticMoveRef.current) {
            isProgrammaticMoveRef.current = false;
          }
        });
        syncZoom();
        themeOnMapRef.current = initialThemeRef.current;
        applyBasemapTone(map, initialThemeRef.current);
      });
      return () => {
        cancelled = true;
        // Unmount: clear every marker registered on this map instance.
        // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot at teardown
        const markers = markersRef.current;
        markers.forEach((m) => m.remove());
        markers.clear();
        const removed = mapInstance.current;
        removed?.remove();
        mapInstance.current = null;
        if (removed && window.__fmtMapInstance === removed) {
          delete window.__fmtMapInstance;
        }
        if (window.__FMT_MAP_DEBUG__) delete window.__FMT_MAP_DEBUG__;
        setMapReady(false);
      };
      // MapLibre instance is created once on mount and removed once on unmount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const resizeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady) return;
      if (resizeTimerRef.current) clearTimeout(resizeTimerRef.current);
      resizeTimerRef.current = setTimeout(() => map.resize(), 120);
    }, [mapReady, mobileSheetHeightPx, mobileLayout, hudInsets]);

    const pushHistoryToMap = useCallback(() => {
      const map = mapInstance.current;
      if (!map || !mapReady || !historyMode || !analysis) return;
      const hotspots = buildHotspotsGeoJson(analysis.hotspots);
      const focus = selectionFocus(analysis, selectedTimelineId);
      const selectedStop =
        focus?.kind === "stop"
          ? (analysis.stops.find((s) => s.id === focus.selectedId) ?? null)
          : null;
      const selectedTrip =
        focus?.kind === "trip"
          ? (analysis.trips.find((t) => t.id === focus.selectedId) ?? null)
          : null;
      const originStopId =
        focus?.kind === "stop" && focus.incomingTrip
          ? (departureStopForTrip(focus.incomingTrip, analysis.stops)?.id ?? null)
          : focus?.kind === "trip"
            ? (focus.departureStop?.id ?? null)
            : null;
      const destStopId =
        focus?.kind === "stop" && focus.outgoingTrip
          ? (arrivalStopForTrip(focus.outgoingTrip, analysis.stops)?.id ?? null)
          : focus?.kind === "trip"
            ? (focus.arrivalStop?.id ?? null)
            : null;
      const stops = buildStopsGeoJson(analysis.stops, {
        selectedId: selectedTimelineId,
        hoveredId: hoveredStopId,
        placeNames: stopPlaceNames,
        focusStopIds: focus ? focus.stopIds : null,
        originStopId,
        destStopId,
        placeClusters,
      });
      const trips = buildTripsGeoJson(
        analysis.trips,
        historyLocations,
        selectedTimelineId,
        analysis.stops,
        analysis.gaps,
        undefined,
        focus ? focus.tripIds : null,
        {
          incomingTripId: focus?.incomingTrip?.id ?? null,
          outgoingTripId: focus?.outgoingTrip?.id ?? null,
          theme: resolvedTheme,
        },
      );
      const legPills = buildLegPillsGeoJson(
        analysis.trips,
        historyLocations,
        analysis.stops,
        analysis.gaps,
        undefined,
        {
          selectedStop,
          incomingTrip: focus?.incomingTrip ?? null,
          outgoingTrip: focus?.outgoingTrip ?? null,
          selectedTrip,
        },
      );
      const gaps = buildGapsGeoJson(
        analysis.gaps,
        selectedTimelineId,
        mapColors.gapLine,
      );
      const breadcrumbs = buildBreadcrumbsGeoJson(
        selectBreadcrumbPoints(historyLocations, focusTrips, showGpsPings),
      );
      historySyncCleanupRef.current?.();
      historySyncCleanupRef.current = syncHistoryGeoJson(
        map,
        { hotspots, stops, trips, legPills, gaps, breadcrumbs },
        mapColors,
        resolvedTheme,
      );
      installDebugHook(map);
    }, [
      analysis,
      historyLocations,
      historyMode,
      installDebugHook,
      mapColors,
      mapReady,
      selectedTimelineId,
      hoveredStopId,
      stopPlaceNames,
      placeClusters,
      resolvedTheme,
      focusTrips,
      showGpsPings,
    ]);

    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady) return;
      if (themeOnMapRef.current === resolvedTheme) return;
      themeOnMapRef.current = resolvedTheme;
      const camera = captureMapCamera(map);
      const style = resolveBasemapStyle(resolvedTheme);
      map.setStyle(style, { diff: false });
      return whenStyleReady(map, () => {
        restoreMapCamera(map, camera);
        applyBasemapTone(map, resolvedTheme);
        pushHistoryToMap();
        installDebugHook(map);
        setStyleVersion((v) => v + 1);
      });
    }, [resolvedTheme, mapReady, pushHistoryToMap, installDebugHook]);

    const historyFitKey = useMemo(() => {
      if (!analysis) return "";
      return `${analysis.deviceKey}:${analysis.fromTst}:${analysis.toTst}`;
    }, [analysis]);

    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady) return;
      if (historyMode && analysis) {
        pushHistoryToMap();
      } else {
        historySyncCleanupRef.current?.();
        historySyncCleanupRef.current = null;
        clearHistoryGeoJson(map);
        cameraStateRef.current = createCameraControllerState();
      }
      return () => {
        historySyncCleanupRef.current?.();
        historySyncCleanupRef.current = null;
      };
    }, [
      analysis,
      historyFitKey,
      historyMode,
      historyLocations,
      mapReady,
      pushHistoryToMap,
      selectedTimelineId,
      hoveredStopId,
      stopPlaceNames,
      placeClusters,
      styleVersion,
    ]);

    // Single Google Maps-style camera controller:
    // Moves ONLY on a new range/person or a new user selection intent.
    // Never moves on data refresh, live poll, server enrichment, hover,
    // place-name resolve, sheet resize, or after manual user zoom/pan.
    const effectiveFitKey = historyFitKeyProp ?? historyFitKey ?? null;
    const selectionSeq = selectionIntent?.seq ?? 0;
    const selectionSource = selectionIntent?.source ?? "url";
    const resolvedSel = useMemo(
      () => resolveSelection(analysis, selectedTimelineId),
      [analysis, selectedTimelineId],
    );

    useEffect(() => {
      const map = mapInstance.current;
      const curAnalysis = analysisRef.current;
      const curLocs = historyLocationsRef.current;
      if (!map || !mapReady || !historyMode || !curAnalysis || !effectiveFitKey) {
        return;
      }

      const { nextState, action } = decideCameraAction(cameraStateRef.current, {
        mapReady,
        historyMode,
        historyFitKey: effectiveFitKey,
        selection: resolvedSel,
        intent: {
          id: selectedTimelineId,
          source: selectionSource,
          seq: selectionSeq,
        },
      });
      cameraStateRef.current = nextState;

      if (action.type === "none") return;

      if (action.type === "fitHistory") {
        const bounds = computeAnalysisBounds(curAnalysis, curLocs);
        if (!bounds) return;
        runProgrammaticCamera(() => {
          map.fitBounds(bounds, {
            padding: getPaddingRef.current(map),
            maxZoom: 14,
            duration: 700,
          });
        });
        return;
      }

      if (action.type === "fitTrip") {
        const trip = curAnalysis.trips.find((t) => t.id === action.tripId);
        if (!trip) return;
        const bounds = boundsForTripFocus(
          trip,
          curLocs,
          curAnalysis.stops,
          curAnalysis.gaps,
        );
        if (!bounds) return;
        const b = new maplibregl.LngLatBounds(bounds[0], bounds[1]);
        runProgrammaticCamera(() => {
          map.fitBounds(b, {
            padding: getPaddingRef.current(map),
            maxZoom: maxZoomForTripDistance(trip.distanceM),
            duration: 700,
          });
        });
        return;
      }

      if (action.type === "focusStop") {
        const stop = curAnalysis.stops.find((x) => x.id === action.stopId);
        if (!stop) return;
        // Google Maps style: center on the stop, zooming in only if currently zoomed out.
        const targetZoom = Math.max(map.getZoom(), 15);
        runProgrammaticCamera(() => {
          map.easeTo({
            center: [stop.lon, stop.lat],
            zoom: targetZoom,
            padding: getPaddingRef.current(map),
            duration: 500,
          });
        });
        return;
      }

      if (action.type === "fitGap") {
        const gap = curAnalysis.gaps.find((g) => g.id === action.gapId);
        if (!gap) return;
        const bounds = gapBounds(gap);
        if (!bounds) return;
        const b = new maplibregl.LngLatBounds(bounds[0], bounds[1]);
        runProgrammaticCamera(() => {
          map.fitBounds(b, {
            padding: getPaddingRef.current(map),
            maxZoom: 14,
            duration: 700,
          });
        });
        return;
      }

      if (action.type === "panIfOffscreen") {
        // Map click rule: NEVER change zoom; only pan if the clicked item is off-screen.
        let target: [number, number] | null = null;
        if (action.kind === "stop") {
          const stop = curAnalysis.stops.find((x) => x.id === action.id);
          if (stop) target = [stop.lon, stop.lat];
        } else if (action.kind === "trip") {
          const trip = curAnalysis.trips.find((t) => t.id === action.id);
          if (trip) {
            const coords = coordinatesForTripFocus(
              trip,
              curLocs,
              curAnalysis.stops,
              curAnalysis.gaps,
            );
            if (coords.length) {
              target = coords[Math.floor(coords.length / 2)]!;
            }
          }
        } else if (action.kind === "gap") {
          const gap = curAnalysis.gaps.find((g) => g.id === action.id);
          if (gap) {
            const b = gapBounds(gap);
            if (b) {
              target = [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2];
            }
          }
        }
        if (!target) return;
        const canvas = map.getCanvas();
        const rect = canvas.getBoundingClientRect();
        const projected = map.project(target);
        const pad = getPaddingRef.current(map);
        if (
          isPointInVisibleViewport(
            { x: projected.x, y: projected.y },
            { width: rect.width, height: rect.height },
            {
              top: pad.top ?? 0,
              bottom: pad.bottom ?? 0,
              left: pad.left ?? 0,
              right: pad.right ?? 0,
            },
          )
        ) {
          return;
        }
        runProgrammaticCamera(() => {
          map.easeTo({
            center: target!,
            padding: pad,
            duration: 350,
          });
        });
      }
    }, [
      effectiveFitKey,
      historyMode,
      mapReady,
      resolvedSel,
      runProgrammaticCamera,
      selectedTimelineId,
      selectionSeq,
      selectionSource,
    ]);

    // Unified map hover & priority click handler:
    // 1. Ignores clicks on map controls / buttons / non-canvas elements.
    // 2. Ignores clicks produced by a drag/pan gesture (moved > 5px or right after dragend).
    // 3. Priority order: stops (bubble or label) > trips > gaps > breadcrumbs > empty map.
    //    So clicking a stop NEVER gets overwritten by a trip line passing underneath it.
    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady) return;

      const onStopEnter = (e: maplibregl.MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id as string | undefined;
        if (id) setHoveredStopId(id);
        map.getCanvas().style.cursor = "pointer";
      };
      const onStopLeave = () => {
        setHoveredStopId(null);
        map.getCanvas().style.cursor = "";
      };
      const onEnter = () => {
        map.getCanvas().style.cursor = "pointer";
      };
      const onLeave = () => {
        map.getCanvas().style.cursor = "";
      };

      const popup = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        className: "fmt-crumb-popup",
        offset: 8,
      });

      const crumbTip = (tst: number, acc: number | null) => {
        const time = new Date(tst * 1000).toLocaleString([], {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
        const accLine =
          acc != null && Number.isFinite(acc)
            ? ` · ±${Math.round(acc)}m`
            : "";
        return `${time}${accLine}`;
      };

      const onCrumbEnter = (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        const tst = Number(feat?.properties?.tst);
        if (!Number.isFinite(tst)) return;
        const acc = feat?.properties?.acc;
        const accNum = acc === null || acc === undefined ? null : Number(acc);
        popup
          .setLngLat(e.lngLat)
          .setHTML(`<span class="fmt-crumb-tip">${crumbTip(tst, accNum)}</span>`)
          .addTo(map);
        map.getCanvas().style.cursor = "pointer";
      };
      const onCrumbLeave = () => {
        popup.remove();
        map.getCanvas().style.cursor = "";
      };

      const canvas = map.getCanvas();
      const onPointerDown = (ev: PointerEvent) => {
        pointerDownRef.current = { x: ev.clientX, y: ev.clientY };
      };
      canvas.addEventListener("pointerdown", onPointerDown, { passive: true });

      const onUnifiedClick = (e: maplibregl.MapMouseEvent) => {
        const origTarget = e.originalEvent?.target as HTMLElement | null;
        if (origTarget && origTarget !== canvas) {
          // Click on a control button, popup, or overlay — never treat as map click.
          return;
        }
        if (performance.now() - lastDragEndAtRef.current < 250) {
          return;
        }
        if (pointerDownRef.current && e.originalEvent) {
          const moved = Math.hypot(
            e.originalEvent.clientX - pointerDownRef.current.x,
            e.originalEvent.clientY - pointerDownRef.current.y,
          );
          if (moved > 5) return;
        }

        if (!historyMode || !analysis) {
          if (mobileLayoutRef.current) {
            onMobileMapBackgroundTapRef.current?.();
          }
          return;
        }

        const existingLayers = (ids: string[]) =>
          ids.filter((id) => Boolean(map.getLayer(id)));

        // 1. Stops first (bubble or label) — highest priority
        const stopLayers = existingLayers([LAYER.stopsBubble, LAYER.stopsLabels]);
        if (stopLayers.length) {
          const stopFeats = map.queryRenderedFeatures(e.point, {
            layers: stopLayers,
          });
          const feat = stopFeats[0];
          const stopId = feat?.properties?.id as string | undefined;
          if (stopId) {
            historyFeatureClickAtRef.current = performance.now();
            const visitIds = String(feat?.properties?.visitIds ?? stopId)
              .split(",")
              .filter(Boolean);
            const cluster = {
              id: stopId,
              stopIds: visitIds.length ? visitIds : [stopId],
              latestStopId: stopId,
            } as PlaceCluster;
            const nextId = nextPlaceVisitId(
              cluster,
              selectedTimelineIdRef.current,
              analysisStopsRef.current,
            );
            onTimelineSelectRef.current(
              nextId ? { kind: "stop", id: nextId } : null,
            );
            if (mobileLayoutRef.current) {
              onMobileHistoryFeatureTapRef.current?.();
            }
            return;
          }
        }

        // 2. Trips second
        const tripLayers = existingLayers([LAYER.tripsLine]);
        if (tripLayers.length) {
          const tripFeats = map.queryRenderedFeatures(e.point, {
            layers: tripLayers,
          });
          const tripId = tripFeats[0]?.properties?.id as string | undefined;
          if (tripId) {
            historyFeatureClickAtRef.current = performance.now();
            onTimelineSelectRef.current(
              selectedTimelineIdRef.current === tripId
                ? null
                : { kind: "trip", id: tripId },
            );
            if (mobileLayoutRef.current) {
              onMobileHistoryFeatureTapRef.current?.();
            }
            return;
          }
        }

        // 3. Gaps third
        const gapLayers = existingLayers([LAYER.gapsLine]);
        if (gapLayers.length) {
          const gapFeats = map.queryRenderedFeatures(e.point, {
            layers: gapLayers,
          });
          const gapId = gapFeats[0]?.properties?.id as string | undefined;
          if (gapId) {
            historyFeatureClickAtRef.current = performance.now();
            onTimelineSelectRef.current(
              selectedTimelineIdRef.current === gapId
                ? null
                : { kind: "gap", id: gapId },
            );
            if (mobileLayoutRef.current) {
              onMobileHistoryFeatureTapRef.current?.();
            }
            return;
          }
        }

        // 4. Breadcrumbs fourth
        const crumbLayers = existingLayers([LAYER.breadcrumbs]);
        if (crumbLayers.length) {
          const crumbFeats = map.queryRenderedFeatures(e.point, {
            layers: crumbLayers,
          });
          const feat = crumbFeats[0];
          const tst = Number(feat?.properties?.tst);
          if (Number.isFinite(tst)) {
            popup
              .setLngLat(e.lngLat)
              .setHTML(
                `<span class="fmt-crumb-tip">${crumbTip(
                  tst,
                  Number(feat?.properties?.acc) || null,
                )}</span>`,
              )
              .addTo(map);
            return;
          }
        }

        // 5. Empty map click clears selection without moving the camera.
        if (selectedTimelineIdRef.current) {
          onTimelineSelectRef.current(null);
        }
        if (mobileLayoutRef.current) {
          onMobileMapBackgroundTapRef.current?.();
        }
      };

      map.on("click", onUnifiedClick);
      if (historyMode && analysis) {
        map.on("mouseenter", LAYER.stopsBubble, onStopEnter);
        map.on("mouseleave", LAYER.stopsBubble, onStopLeave);
        map.on("mouseenter", LAYER.tripsLine, onEnter);
        map.on("mouseleave", LAYER.tripsLine, onLeave);
        map.on("mouseenter", LAYER.gapsLine, onEnter);
        map.on("mouseleave", LAYER.gapsLine, onLeave);
        map.on("mouseenter", LAYER.breadcrumbs, onCrumbEnter);
        map.on("mouseleave", LAYER.breadcrumbs, onCrumbLeave);
      }

      return () => {
        popup.remove();
        canvas.removeEventListener("pointerdown", onPointerDown);
        map.off("click", onUnifiedClick);
        map.off("mouseenter", LAYER.stopsBubble, onStopEnter);
        map.off("mouseleave", LAYER.stopsBubble, onStopLeave);
        map.off("mouseenter", LAYER.tripsLine, onEnter);
        map.off("mouseleave", LAYER.tripsLine, onLeave);
        map.off("mouseenter", LAYER.gapsLine, onEnter);
        map.off("mouseleave", LAYER.gapsLine, onLeave);
        map.off("mouseenter", LAYER.breadcrumbs, onCrumbEnter);
        map.off("mouseleave", LAYER.breadcrumbs, onCrumbLeave);
      };
    }, [analysis, historyMode, mapReady, styleVersion]);

    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady) return;

      const onUserGesture = (e: maplibregl.MapLibreEvent) => {
        if (!e.originalEvent) return;
        if (isProgrammaticMoveRef.current) return;
        cameraStateRef.current = markUserCameraInteraction(
          cameraStateRef.current,
        );
        onMobileMapUserGestureRef.current?.();
      };
      const onDragEnd = () => {
        lastDragEndAtRef.current = performance.now();
      };

      map.on("dragstart", onUserGesture);
      map.on("dragend", onDragEnd);
      map.on("zoomstart", onUserGesture);
      map.on("rotatestart", onUserGesture);
      map.on("touchstart", onUserGesture);
      return () => {
        map.off("dragstart", onUserGesture);
        map.off("dragend", onDragEnd);
        map.off("zoomstart", onUserGesture);
        map.off("rotatestart", onUserGesture);
        map.off("touchstart", onUserGesture);
      };
    }, [mapReady]);

    const updatePinEl = useCallback(
      (pin: HTMLElement, loc: SpreadLoc, selected: boolean) => {
        pin.className = selected ? "fmt-pin-selected" : "fmt-pin";
        pin.style.borderColor = selected ? mapColors.amber : mapColors.seaGlass;
        pin.style.background = `linear-gradient(145deg, ${mapColors.navy}, ${mapColors.abyss})`;
        const freshDot = pin.querySelector("[data-fresh-dot]");
        if (isLocationFresh(loc.tst)) {
          if (!freshDot) {
            const dot = document.createElement("span");
            dot.dataset.freshDot = "1";
            dot.style.cssText = [
              "position:absolute;right:0;bottom:0;width:10px;height:10px;border-radius:9999px;",
              `background:var(--c2-green-ink);border:2px solid ${mapColors.markerStroke};`,
            ].join("");
            pin.appendChild(dot);
          }
        } else {
          freshDot?.remove();
        }
      },
      [mapColors],
    );

    const buildPinEl = useCallback(
      (loc: SpreadLoc, selected: boolean) => {
        const el = document.createElement("div");
        el.className = "fmt-marker";
        el.dataset.testid = "tracker-person-marker";
        const pin = document.createElement("div");
        pin.style.cssText = [
          "width:32px;height:32px;border-radius:9999px;display:flex;align-items:center;justify-content:center;",
          "border:2px solid;",
          "box-shadow:0 4px 14px rgba(0,0,0,0.35);position:relative;",
        ].join("");
        const faceSrc = faceDataUrl(loc.face);
        if (faceSrc) {
          const img = document.createElement("img");
          img.src = faceSrc;
          img.alt = "";
          img.style.cssText =
            "width:28px;height:28px;border-radius:9999px;object-fit:cover;";
          pin.appendChild(img);
        } else {
          const span = document.createElement("span");
          span.textContent = initialsFromName(displayName(loc));
          span.style.cssText = `font:700 12px system-ui;color:${mapColors.seaGlass}`;
          pin.appendChild(span);
        }
        updatePinEl(pin, loc, selected);
        el.appendChild(pin);
        return el;
      },
      [mapColors.seaGlass, updatePinEl],
    );

    const buildClusterEl = useCallback(
      (count: number) => {
        const el = document.createElement("div");
        el.dataset.testid = "tracker-cluster-marker";
        const cluster = document.createElement("div");
        cluster.style.cssText = [
          "min-width:28px;height:28px;padding:0 8px;border-radius:9999px;",
          "display:flex;align-items:center;justify-content:center;",
          `background:linear-gradient(145deg, ${mapColors.seaGlass}, ${mapColors.seaGlass});`,
          `color:${mapColors.abyss};font:800 12px system-ui;`,
          "box-shadow:0 4px 16px rgba(43,212,200,0.35);",
        ].join("");
        cluster.textContent = String(count);
        el.appendChild(cluster);
        return el;
      },
      [mapColors],
    );

    const upsertMarker = useCallback(
      (
        existing: maplibregl.Marker | undefined,
        id: string,
        lon: number,
        lat: number,
        element: HTMLElement,
        map: maplibregl.Map,
        onClick: () => void,
      ) => {
        const hit =
          element.querySelector<HTMLElement>("[class*='fmt-pin']") ??
          element.firstElementChild;
        if (hit instanceof HTMLElement) {
          hit.style.cursor = "pointer";
          let arm: { x: number; y: number } | null = null;
          hit.onpointerdown = (e) => {
            arm = { x: e.clientX, y: e.clientY };
          };
          hit.onpointerup = (e) => {
            if (!arm) return;
            const moved = Math.hypot(e.clientX - arm.x, e.clientY - arm.y);
            arm = null;
            if (moved < 8) {
              e.stopPropagation();
              onClick();
            }
          };
        }
        if (existing) {
          existing.setLngLat([lon, lat]);
          const pin = element.querySelector<HTMLElement>(".fmt-pin, .fmt-pin-selected");
          const existingPin = existing.getElement().querySelector<HTMLElement>(
            ".fmt-pin, .fmt-pin-selected",
          );
          if (pin && existingPin && pin !== existingPin) {
            existingPin.replaceWith(pin);
          }
          return existing;
        }
        const marker = new maplibregl.Marker({ element, anchor: "center" })
          .setLngLat([lon, lat])
          .addTo(map);
        markersRef.current.set(id, marker);
        return marker;
      },
      [],
    );



    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady) return;

      if (suppressOverviewPersonMarkers(historyMode, selectedKey)) {
        markersRef.current.forEach((m) => m.remove());
        markersRef.current.clear();
        return;
      }

      const bounds = map.getBounds();
      const bbox: [number, number, number, number] = [
        bounds.getWest(),
        bounds.getSouth(),
        bounds.getEast(),
        bounds.getNorth(),
      ];
      const clusters = index.getClusters(bbox, clusterZoom);
      const active = new Set<string>();

      clusters.forEach((feat) => {
        const [lon, lat] = feat.geometry.coordinates as [number, number];
        const props = feat.properties as PinProps & {
          cluster_id?: number;
          point_count?: number;
        };

        if (props.cluster && props.cluster_id !== undefined) {
          const count = props.point_count ?? 2;
          const el = buildClusterEl(count);
          const id = `c-${props.cluster_id}`;
          upsertMarker(
            markersRef.current.get(id),
            id,
            lon,
            lat,
            el,
            map,
            () =>
              runProgrammaticCamera(() =>
                map.flyTo({
                  center: [lon, lat],
                  zoom: map.getZoom() + 2,
                  duration: 700,
                  essential: true,
                }),
              ),
          );
          active.add(id);
          return;
        }

        const key = props.personKey!;
        const loc = spread.find((s) => personKey(s) === key);
        if (!loc) return;
        const markerId = key;
        const marker = markersRef.current.get(markerId);
        if (marker) {
          marker.setLngLat([lon, lat]);
          const pin = marker
            .getElement()
            .querySelector<HTMLElement>(".fmt-pin, .fmt-pin-selected");
          if (pin) updatePinEl(pin, loc, selectedKey === key);
        } else {
          const el = buildPinEl(loc, selectedKey === key);
          upsertMarker(
            undefined,
            markerId,
            lon,
            lat,
            el,
            map,
            () => selectPersonFromMap(key),
          );
        }
        active.add(key);
      });

      markersRef.current.forEach((marker, id) => {
        if (!active.has(id)) {
          marker.remove();
          markersRef.current.delete(id);
        }
      });
    }, [
      buildClusterEl,
      buildPinEl,
      historyMode,
      index,
      mapReady,
      runProgrammaticCamera,
      selectPersonFromMap,
      selectedKey,
      spread,
      upsertMarker,
      updatePinEl,
      clusterZoom,
      mapColors,
    ]);

    return (
      <div
        id="fmt-map-container"
        data-testid="tracker-map"
        data-map-ready={mapReady ? "true" : "false"}
        className="relative h-full w-full bg-[var(--c2-map-fallback)]"
      >
        <div
          ref={containerRef}
          className="h-full w-full"
          role="application"
          aria-label="Map"
        />
      </div>
    );
}