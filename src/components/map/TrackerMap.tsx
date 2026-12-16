"use client";

import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Supercluster from "supercluster";
import { createRoot, type Root } from "react-dom/client";
import { Avatar } from "@/components/ui/Avatar";
import type { RecorderLocation } from "@/lib/api/types";
import { displayName } from "@/lib/api/types";
import { isMockEnabled, mapStyleForColorScheme } from "@/lib/config";
import { OFM_SYMBOL_FONT } from "@/lib/map/openFreeMapFonts";
import { faceDataUrl } from "@/lib/format";
import { formatRelativeTime } from "@/lib/format";
import { createMap } from "@/lib/map/createMap";
import {
  trackFingerprint,
  trackLegsGeoJson,
  trackPointsGeoJson,
} from "@/lib/map/historyPointsGeoJson";
import type { TrackLeg } from "@/lib/track/gaps";
import {
  mapTargetForSelection,
  selectionKey,
  type HistorySelection,
  type SelectableKind,
} from "@/lib/history/timelineSelection";
import type { TimelineItem } from "@/lib/track/segment";
import { mapFitPadding } from "@/lib/map/mapFitPadding";
import { smoothTowards } from "@/lib/map/interpolate";
import { spreadCoincident, type SpreadLocation } from "@/lib/map/spread";
import type { TrackPoint } from "@/lib/track/filter";

export interface HistoryRenderStats {
  zoom: number;
  dotFeatures: number;
  labelFeatures: number;
  lineFeatures: number;
}

export interface TrackerMapHandle {
  flyTo: (lon: number, lat: number, zoom?: number) => void;
  fitAll: (locations: RecorderLocation[]) => void;
  fitTrack: (points: TrackPoint[]) => void;
  /** Center history track at label-friendly zoom (no animation). */
  focusHistoryTrack: (zoom?: number) => void;
  waitMapIdle: () => Promise<void>;
  getHistoryRenderStats: () => HistoryRenderStats | null;
  openFirstHistoryDotPopup: () => boolean;
}

export type HistoryTrackPayload = {
  points: TrackPoint[];
  legs: TrackLeg[];
  timeline: TimelineItem[];
  playTst: number | null;
};

export type HistoryOverlay = HistoryTrackPayload & {
  selection: HistorySelection | null;
};

type Props = {
  locations: RecorderLocation[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  mapRef?: React.MutableRefObject<TrackerMapHandle | null>;
  historyMode: boolean;
  history: HistoryOverlay | null;
  onHistorySelectionChange: (selection: HistorySelection | null) => void;
  /** Height of mobile bottom sheet (px), for fit/fly padding. */
  mobileSheetHeightPx?: number;
  mobileLayout?: boolean;
  /** Mobile: true MapLibre click on empty map (not pan/pinch). */
  onMobileMapBackgroundTap?: () => void;
  onMobileHistoryFeatureTap?: () => void;
  onMobileLiveMarkerTap?: () => void;
  /** Mobile: user pan / pinch / rotate (not programmatic camera moves). */
  onMobileMapUserGesture?: () => void;
};

function personKey(loc: RecorderLocation): string {
  return `${loc.username}/${loc.device}`;
}

type PinProps = {
  cluster: boolean;
  personKey?: string;
  name?: string;
  face?: string;
};

const TRACK_SOURCE = "fmt-track";
const TRACK_LAYER = "fmt-track-line";
const TRACK_DASHED_SOURCE = "fmt-track-dashed";
const TRACK_DASHED_LAYER = "fmt-track-dashed-line";
const TRACK_POINTS_SOURCE = "fmt-track-points";
const TRACK_DOTS_LAYER = "fmt-track-dots";
const TRACK_LABELS_LAYER = "fmt-track-labels";
const MAP_AVATAR_PX = 30;
const CLUSTER_FACE_PX = 22;
const LABEL_MIN_ZOOM = 15;

declare global {
  interface Window {
    fmtMap?: TrackerMapHandle;
  }
}

export function TrackerMap({
  locations,
  selectedKey,
  onSelect,
  mapRef,
  historyMode,
  history,
  onHistorySelectionChange,
  mobileSheetHeightPx = 0,
  mobileLayout = false,
  onMobileMapBackgroundTap,
  onMobileHistoryFeatureTap,
  onMobileLiveMarkerTap,
  onMobileMapUserGesture,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const avatarRootsRef = useRef<Map<string, Root>>(new Map());
  const displayPos = useRef<Map<string, { lat: number; lon: number }>>(new Map());
  const [zoom, setZoom] = useState(10);
  const [mapReady, setMapReady] = useState(false);
  const animRef = useRef<number | null>(null);
  const playMarkerRef = useRef<maplibregl.Marker | null>(null);
  const trackFitFingerprint = useRef<string | null>(null);
  const selectionCameraKey = useRef<string | null>(null);
  const onHistorySelectionChangeRef = useRef(onHistorySelectionChange);
  onHistorySelectionChangeRef.current = onHistorySelectionChange;
  const mobileLayoutRef = useRef(mobileLayout);
  mobileLayoutRef.current = mobileLayout;
  const onMobileMapBackgroundTapRef = useRef(onMobileMapBackgroundTap);
  onMobileMapBackgroundTapRef.current = onMobileMapBackgroundTap;
  const onMobileHistoryFeatureTapRef = useRef(onMobileHistoryFeatureTap);
  onMobileHistoryFeatureTapRef.current = onMobileHistoryFeatureTap;
  const onMobileLiveMarkerTapRef = useRef(onMobileLiveMarkerTap);
  onMobileLiveMarkerTapRef.current = onMobileLiveMarkerTap;
  const onMobileMapUserGestureRef = useRef(onMobileMapUserGesture);
  onMobileMapUserGestureRef.current = onMobileMapUserGesture;
  /** Layer feature clicks also emit a generic map click; ignore that follow-up. */
  const historyFeatureClickAtRef = useRef(0);
  const historyPopupRef = useRef<maplibregl.Popup | null>(null);
  const historyRef = useRef(history);
  historyRef.current = history;
  const openHistoryDotPopupRef = useRef<
    (feature: maplibregl.MapGeoJSONFeature) => void
  >(() => {});
  const dark = useRef(
    typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  const visibleLocations = useMemo(() => {
    if (!historyMode || !selectedKey) return locations;
    return locations.filter((p) => personKey(p) === selectedKey);
  }, [locations, historyMode, selectedKey]);

  const spread = useMemo(
    () => spreadCoincident(visibleLocations),
    [visibleLocations],
  );

  const selectPersonFromMap = useCallback(
    (key: string) => {
      onSelect(key);
      if (mobileLayoutRef.current) {
        onMobileLiveMarkerTapRef.current?.();
      }
    },
    [onSelect],
  );

  const index = useMemo(() => {
    const sc = new Supercluster<PinProps, PinProps>({ radius: 60, maxZoom: 18 });
    if (historyMode) {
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
      },
      geometry: {
        type: "Point" as const,
        coordinates: [loc.displayLon, loc.displayLat],
      },
    }));
    sc.load(points);
    return sc;
  }, [spread, historyMode]);

  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !mapReady) return;
    map.resize();
  }, [mapReady, mobileSheetHeightPx, mobileLayout]);

  const insetRef = useRef({ bottom: mobileSheetHeightPx, mobile: mobileLayout });
  insetRef.current = { bottom: mobileSheetHeightPx, mobile: mobileLayout };

  const getPadding = useCallback(
    () =>
      mapFitPadding(
        { bottom: insetRef.current.bottom },
        { mobile: insetRef.current.mobile },
      ),
    [],
  );

  const flyTo = useCallback((lon: number, lat: number, z = 14) => {
    mapInstance.current?.flyTo({
      center: [lon, lat],
      zoom: z,
      duration: 1400,
      essential: true,
      curve: 1.35,
      padding: getPadding(),
    });
  }, [getPadding]);

  const fitAll = useCallback((locs: RecorderLocation[]) => {
    const map = mapInstance.current;
    if (!map || locs.length === 0) return;
    if (locs.length === 1) {
      flyTo(locs[0].lon, locs[0].lat, 13);
      return;
    }
    const bounds = new maplibregl.LngLatBounds();
    locs.forEach((l) => bounds.extend([l.lon, l.lat]));
    map.fitBounds(bounds, {
      padding: getPadding(),
      maxZoom: 11,
      duration: 900,
    });
  }, [flyTo, getPadding]);

  const fitTrack = useCallback(
    (points: TrackPoint[]) => {
      const map = mapInstance.current;
      if (!map || points.length === 0) return;
      if (points.length === 1) {
        flyTo(points[0].lon, points[0].lat, 15);
        return;
      }
      const bounds = new maplibregl.LngLatBounds();
      points.forEach((p) => bounds.extend([p.lon, p.lat]));
      map.fitBounds(bounds, {
        padding: getPadding(),
        maxZoom: 14,
        duration: 900,
      });
    },
    [flyTo, getPadding],
  );

  const waitMapIdle = useCallback((): Promise<void> => {
    const map = mapInstance.current;
    if (!map) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => resolve();
      if (!map.isMoving() && map.loaded() && map.areTilesLoaded()) {
        done();
        return;
      }
      map.once("idle", done);
    });
  }, []);

  const focusHistoryTrack = useCallback((zoom = 15.6) => {
    const map = mapInstance.current;
    const pts = historyRef.current?.points;
    if (!map || !pts?.length) return;
    const bounds = new maplibregl.LngLatBounds();
    pts.forEach((p) => bounds.extend([p.lon, p.lat]));
    const center = bounds.getCenter();
    map.jumpTo({
      center: [center.lng, center.lat],
      zoom,
      bearing: 0,
      pitch: 0,
    });
  }, []);

  const getHistoryRenderStats = useCallback((): HistoryRenderStats | null => {
    const map = mapInstance.current;
    if (!map) return null;
    const dotFeatures = map.queryRenderedFeatures({ layers: [TRACK_DOTS_LAYER] }).length;
    const labelFeatures = map.queryRenderedFeatures({
      layers: [TRACK_LABELS_LAYER],
    }).length;
    const lineFeatures =
      map.queryRenderedFeatures({ layers: [TRACK_LAYER] }).length +
      map.queryRenderedFeatures({ layers: [TRACK_DASHED_LAYER] }).length;
    return {
      zoom: map.getZoom(),
      dotFeatures,
      labelFeatures,
      lineFeatures,
    };
  }, []);

  const openFirstHistoryDotPopup = useCallback((): boolean => {
    const map = mapInstance.current;
    if (!map) return false;
    const feats = map.queryRenderedFeatures({ layers: [TRACK_DOTS_LAYER] });
    if (!feats[0]) return false;
    openHistoryDotPopupRef.current(feats[0]);
    return true;
  }, []);

  useEffect(() => {
    const handle: TrackerMapHandle = {
      flyTo,
      fitAll,
      fitTrack,
      focusHistoryTrack,
      waitMapIdle,
      getHistoryRenderStats,
      openFirstHistoryDotPopup,
    };
    if (mapRef) mapRef.current = handle;
    if (isMockEnabled()) window.fmtMap = handle;
    return () => {
      if (isMockEnabled() && window.fmtMap === handle) delete window.fmtMap;
    };
  }, [
    mapRef,
    flyTo,
    fitAll,
    fitTrack,
    focusHistoryTrack,
    waitMapIdle,
    getHistoryRenderStats,
    openFirstHistoryDotPopup,
  ]);

  useEffect(() => {
    if (!containerRef.current || mapInstance.current) return;
    let cancelled = false;

    void createMap(
      containerRef.current,
      mapStyleForColorScheme(dark.current),
    ).then((map) => {
      if (cancelled) {
        map.remove();
        return;
      }
      mapInstance.current = map;
      if (typeof window !== "undefined") {
        (window as unknown as { __fmtMapInstance?: maplibregl.Map }).__fmtMapInstance =
          map;
      }
      setMapReady(true);
      const syncZoom = () => {
        const z = map.getZoom();
        setZoom((prev) => (Math.abs(prev - z) > 1e-4 ? z : prev));
      };
      map.on("zoom", syncZoom);
      map.on("moveend", syncZoom);
      const container = containerRef.current;
      const markIdle = () => container?.setAttribute("data-map-idle", "true");
      const clearIdle = () => container?.removeAttribute("data-map-idle");
      map.on("idle", markIdle);
      map.on("movestart", clearIdle);
      map.on("dataloading", clearIdle);
      markIdle();
    });

    return () => {
      cancelled = true;
      const roots = avatarRootsRef.current;
      const markers = markersRef.current;
      roots.forEach((r) => r.unmount());
      roots.clear();
      markers.forEach((m) => m.remove());
      markers.clear();
      playMarkerRef.current?.remove();
      mapInstance.current?.remove();
      mapInstance.current = null;
    };
  }, []);

  const removeHistoryLayers = useCallback((map: maplibregl.Map) => {
    for (const id of [
      TRACK_LABELS_LAYER,
      TRACK_DOTS_LAYER,
      TRACK_DASHED_LAYER,
      TRACK_LAYER,
    ]) {
      if (map.getLayer(id)) map.removeLayer(id);
    }
    for (const id of [TRACK_POINTS_SOURCE, TRACK_DASHED_SOURCE, TRACK_SOURCE]) {
      if (map.getSource(id)) map.removeSource(id);
    }
  }, []);

  const syncTrackLayers = useCallback(() => {
    const map = mapInstance.current;
    if (!map || !history?.points.length) return;

    const selection = history.selection;
    const solidGeojson = trackLegsGeoJson(
      history.legs,
      "solid",
      history.timeline,
      selection,
    );
    const dashedGeojson = trackLegsGeoJson(
      history.legs,
      "dashed",
      history.timeline,
      selection,
    );
    const pointGeojson = trackPointsGeoJson(
      history.points,
      history.timeline,
      selection,
    );

    const accentStroke = dark.current ? "#38bdf8" : "#1d4ed8";
    const dimStroke = dark.current ? "#0f172a" : "#ffffff";

    const apply = () => {
      removeHistoryLayers(map);
      map.addSource(TRACK_SOURCE, { type: "geojson", data: solidGeojson });
      map.addLayer({
        id: TRACK_LAYER,
        type: "line",
        source: TRACK_SOURCE,
        paint: {
          "line-color": dark.current ? "#60a5fa" : "#2563eb",
          "line-width": selection
            ? ["case", ["==", ["get", "selected"], 1], 8, 2.5]
            : 5,
          "line-opacity": selection
            ? ["case", ["==", ["get", "selected"], 1], 1, 0.28]
            : 0.9,
        },
        layout: { "line-cap": "round", "line-join": "round" },
      });

      map.addSource(TRACK_DASHED_SOURCE, {
        type: "geojson",
        data: dashedGeojson,
      });
      map.addLayer({
        id: TRACK_DASHED_LAYER,
        type: "line",
        source: TRACK_DASHED_SOURCE,
        paint: {
          "line-color": dark.current ? "#94a3b8" : "#64748b",
          "line-width": selection
            ? ["case", ["==", ["get", "selected"], 1], 7, 2.5]
            : 4,
          "line-opacity": selection
            ? ["case", ["==", ["get", "selected"], 1], 0.95, 0.25]
            : 0.85,
          "line-dasharray": [2, 2],
        },
        layout: { "line-cap": "round", "line-join": "round" },
      });

      map.addSource(TRACK_POINTS_SOURCE, { type: "geojson", data: pointGeojson });
      map.addLayer({
        id: TRACK_DOTS_LAYER,
        type: "circle",
        source: TRACK_POINTS_SOURCE,
        paint: {
          "circle-radius": selection
            ? ["case", ["==", ["get", "selected"], 1], 9, 4]
            : 4,
          "circle-color": dark.current ? "#93c5fd" : "#1d4ed8",
          "circle-stroke-width": selection
            ? ["case", ["==", ["get", "selected"], 1], 3, 1.5]
            : 1.5,
          "circle-stroke-color": selection
            ? ["case", ["==", ["get", "selected"], 1], accentStroke, dimStroke]
            : dimStroke,
          "circle-opacity": selection
            ? ["case", ["==", ["get", "selected"], 1], 1, 0.55]
            : 1,
        },
      });
      map.addLayer({
        id: TRACK_LABELS_LAYER,
        type: "symbol",
        source: TRACK_POINTS_SOURCE,
        minzoom: LABEL_MIN_ZOOM,
        layout: {
          "text-field": ["get", "timeLabel"],
          "text-size": 11,
          "text-offset": [0, 1.1],
          "text-anchor": "top",
          "text-font": [...OFM_SYMBOL_FONT],
          "text-allow-overlap": false,
          "text-ignore-placement": false,
          "text-optional": true,
          "symbol-sort-key": ["get", "tst"],
        },
        paint: {
          "text-color": dark.current ? "#e2e8f0" : "#1e293b",
          "text-halo-color": dark.current ? "#0f172a" : "#ffffff",
          "text-halo-width": 1.25,
        },
      });
    };

    if (map.isStyleLoaded()) apply();
    else map.once("idle", apply);
  }, [history, removeHistoryLayers]);

  const trackKey = useMemo(
    () => (history?.points ? trackFingerprint(history.points) : ""),
    [history?.points],
  );

  const historyVisualKey = useMemo(() => {
    if (!history?.points.length) return "";
    const sel = history.selection
      ? selectionKey(history.selection)
      : "none";
    return `${trackFingerprint(history.points)}:${sel}`;
  }, [history?.points, history?.selection]);

  useEffect(() => {
    if (!mapReady) return;
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => {
      const map = mapInstance.current;
      if (!map) return;
      const isDark = mql.matches;
      if (isDark === dark.current) return;
      dark.current = isDark;
      map.setStyle(mapStyleForColorScheme(isDark));
      map.once("idle", () => {
        if (historyMode && history) syncTrackLayers();
      });
    };
    mql.addEventListener("change", onScheme);
    return () => mql.removeEventListener("change", onScheme);
  }, [mapReady, historyMode, history, syncTrackLayers]);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapInstance.current;
    if (!map) return;
    if (historyMode && history?.points.length) {
      syncTrackLayers();
    } else {
      removeHistoryLayers(map);
      trackFitFingerprint.current = null;
      historyPopupRef.current?.remove();
    }
  }, [
    historyMode,
    historyVisualKey,
    mapReady,
    syncTrackLayers,
    removeHistoryLayers,
    history?.points.length,
  ]);

  useEffect(() => {
    if (!mapReady || !historyMode || !history?.points.length || !trackKey) return;
    if (trackFitFingerprint.current === trackKey) return;
    trackFitFingerprint.current = trackKey;
    fitTrack(history.points);
  }, [historyMode, trackKey, mapReady, fitTrack, history?.points]);

  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !historyMode || !history?.selection) return;
    const key = selectionKey(history.selection);
    if (selectionCameraKey.current === key) return;
    selectionCameraKey.current = key;
    const target = mapTargetForSelection(
      history.selection,
      history.timeline,
      history.points,
    );
    if (!target) return;
    if (target.fitPoints.length >= 2) {
      const bounds = new maplibregl.LngLatBounds();
      target.fitPoints.forEach((p) => bounds.extend([p.lon, p.lat]));
      map.fitBounds(bounds, {
        padding: getPadding(),
        maxZoom: history.selection.kind === "trip" ? 14 : 15.5,
        duration: 900,
      });
    } else {
      map.flyTo({
        center: [target.lon, target.lat],
        zoom: 15.5,
        duration: 900,
        essential: true,
        padding: getPadding(),
      });
    }
  }, [
    historyMode,
    history?.selection,
    history?.timeline,
    history?.points,
    getPadding,
    mobileSheetHeightPx,
  ]);

  useEffect(() => {
    if (!history?.selection) {
      selectionCameraKey.current = null;
    }
  }, [history?.selection]);

  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !historyMode || !history?.playTst) return;
    const flat = history.points;
    if (!flat.length) return;
    const pt =
      flat.find((p) => p.tst >= history.playTst!) ?? flat[flat.length - 1];

    if (!playMarkerRef.current) {
      const el = document.createElement("div");
      el.className = "fmt-playhead";
      playMarkerRef.current = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([pt.lon, pt.lat])
        .addTo(map);
    } else {
      playMarkerRef.current.setLngLat([pt.lon, pt.lat]);
    }
  }, [historyMode, history, mapReady]);

  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !mapReady || !historyMode) return;

    const formatPopup = (
      props: Record<string, string | number | null> | undefined,
    ) => {
      if (!props) return "";
      const acc =
        props.acc === null || props.acc === undefined
          ? "unknown"
          : `${props.acc} m`;
      const addr = props.addr ? String(props.addr) : "No address";
      return `<div class="fmt-track-popup"><strong>${props.timeLabel}</strong><br/>Accuracy: ${acc}<br/>${addr}</div>`;
    };

    const openPopup = (feature: maplibregl.MapGeoJSONFeature) => {
      const coords = (feature.geometry as GeoJSON.Point).coordinates.slice() as [
        number,
        number,
      ];
      historyPopupRef.current?.remove();
      historyPopupRef.current = new maplibregl.Popup({
        closeButton: true,
        maxWidth: "240px",
        className: "fmt-map-popup",
      })
        .setLngLat(coords)
        .setHTML(formatPopup(feature.properties))
        .addTo(map);
    };
    openHistoryDotPopupRef.current = openPopup;

    const pickSelection = (
      props: Record<string, string | number | null> | undefined,
    ) => {
      const kind = props?.selectionKind as SelectableKind | "" | undefined;
      const id = props?.selectionId as string | undefined;
      if (!kind || !id) return;
      onHistorySelectionChangeRef.current({ kind, id });
    };

    const onDotClick = (e: maplibregl.MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (feat) {
        e.preventDefault();
        historyFeatureClickAtRef.current = performance.now();
        pickSelection(feat.properties);
        openPopup(feat);
        if (mobileLayoutRef.current) {
          onMobileHistoryFeatureTapRef.current?.();
        }
      }
    };
    const onLineClick = (e: maplibregl.MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (feat) {
        e.preventDefault();
        historyFeatureClickAtRef.current = performance.now();
        pickSelection(feat.properties);
        if (mobileLayoutRef.current) {
          onMobileHistoryFeatureTapRef.current?.();
        }
      }
    };
    const onEnter = (e: maplibregl.MapLayerMouseEvent) => {
      map.getCanvas().style.cursor = "pointer";
      const feat = e.features?.[0];
      if (feat && window.matchMedia("(hover: hover)").matches) openPopup(feat);
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = "";
      if (window.matchMedia("(hover: hover)").matches) {
        historyPopupRef.current?.remove();
      }
    };

    const onMapClick = (e: maplibregl.MapMouseEvent) => {
      const hits = map.queryRenderedFeatures(e.point, {
        layers: [TRACK_DOTS_LAYER, TRACK_LAYER, TRACK_DASHED_LAYER],
      });
      if (hits.length > 0) return;
      if (performance.now() - historyFeatureClickAtRef.current < 250) return;
      onHistorySelectionChangeRef.current(null);
      if (mobileLayoutRef.current) {
        onMobileMapBackgroundTapRef.current?.();
      }
    };

    map.on("click", TRACK_DOTS_LAYER, onDotClick);
    map.on("click", TRACK_LAYER, onLineClick);
    map.on("click", TRACK_DASHED_LAYER, onLineClick);
    map.on("mouseenter", TRACK_DOTS_LAYER, onEnter);
    map.on("mouseleave", TRACK_DOTS_LAYER, onLeave);
    map.on("mouseenter", TRACK_LAYER, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseenter", TRACK_DASHED_LAYER, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", TRACK_LAYER, onLeave);
    map.on("mouseleave", TRACK_DASHED_LAYER, onLeave);
    map.on("click", onMapClick);

    return () => {
      map.off("click", TRACK_DOTS_LAYER, onDotClick);
      map.off("click", TRACK_LAYER, onLineClick);
      map.off("click", TRACK_DASHED_LAYER, onLineClick);
      map.off("mouseenter", TRACK_DOTS_LAYER, onEnter);
      map.off("mouseleave", TRACK_DOTS_LAYER, onLeave);
      map.off("mouseleave", TRACK_LAYER, onLeave);
      map.off("mouseleave", TRACK_DASHED_LAYER, onLeave);
      map.off("click", onMapClick);
      historyPopupRef.current?.remove();
    };
  }, [historyMode, mapReady, historyVisualKey]);

  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !mapReady || !mobileLayout || historyMode) return;

    const onMapClick = () => {
      onMobileMapBackgroundTapRef.current?.();
    };
    map.on("click", onMapClick);
    return () => {
      map.off("click", onMapClick);
    };
  }, [mapReady, mobileLayout, historyMode]);

  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !mapReady || !mobileLayout) return;

    const onUserGesture = (e: maplibregl.MapLibreEvent) => {
      if (!e.originalEvent) return;
      onMobileMapUserGestureRef.current?.();
    };

    map.on("movestart", onUserGesture);
    map.on("zoomstart", onUserGesture);
    map.on("rotatestart", onUserGesture);
    return () => {
      map.off("movestart", onUserGesture);
      map.off("zoomstart", onUserGesture);
      map.off("rotatestart", onUserGesture);
    };
  }, [mapReady, mobileLayout]);

  const mountAvatar = (mount: HTMLElement, loc: SpreadLocation) => {
    const key = personKey(loc);
    let root = avatarRootsRef.current.get(key);
    if (!root) {
      root = createRoot(mount);
      avatarRootsRef.current.set(key, root);
    }
    root.render(
      <Avatar name={displayName(loc)} face={loc.face} size={MAP_AVATAR_PX} />,
    );
  };

  const buildClusterEl = (
    members: { name: string; face?: string }[],
    count: number,
  ) => {
    const el = document.createElement("div");
    el.className = "fmt-marker";
    const cluster = document.createElement("div");
    cluster.className = "fmt-cluster";
    const stack = document.createElement("div");
    stack.className = "fmt-stack";
    members.slice(0, 3).forEach((m, i) => {
      const item = document.createElement("div");
      item.className = "fmt-stack-item";
      item.style.setProperty("--i", String(i));
      const src = faceDataUrl(m.face);
      if (src) {
        const img = document.createElement("img");
        img.src = src;
        img.alt = "";
        img.width = CLUSTER_FACE_PX;
        img.height = CLUSTER_FACE_PX;
        item.appendChild(img);
      } else {
        item.textContent = m.name
          .split(/\s+/)
          .map((w) => w[0])
          .join("")
          .slice(0, 2)
          .toUpperCase();
      }
      stack.appendChild(item);
    });
    const badge = document.createElement("span");
    badge.className = "fmt-cluster-count";
    badge.textContent = String(count);
    cluster.append(stack, badge);
    el.appendChild(cluster);
    return el;
  };

  useEffect(() => {
    const map = mapInstance.current;
    if (!mapReady || !map) return;

    if (historyMode) {
      const active = new Set<string>();
      if (spread.length === 1) {
        const loc = spread[0];
        const key = personKey(loc);
        active.add(key);
        const el = document.createElement("div");
        el.className = "fmt-marker";
        const pin = document.createElement("div");
        pin.className = "fmt-pin fmt-selected";
        const mount = document.createElement("div");
        mount.className = "fmt-avatar-mount";
        pin.appendChild(mount);
        el.appendChild(pin);
        mountAvatar(mount, loc);
        upsertMarker(
          markersRef.current.get(key),
          key,
          loc.displayLon,
          loc.displayLat,
          el,
          map,
          markersRef,
          () => selectPersonFromMap(key),
        );
      }
      markersRef.current.forEach((m, id) => {
        if (!active.has(id)) {
          m.remove();
          markersRef.current.delete(id);
        }
      });
      return;
    }

    const bounds = map.getBounds();
    const bbox: [number, number, number, number] = [
      bounds.getWest(),
      bounds.getSouth(),
      bounds.getEast(),
      bounds.getNorth(),
    ];
    const clusters = index.getClusters(bbox, Math.floor(zoom));
    const active = new Set<string>();

    clusters.forEach((feat) => {
      const [lon, lat] = feat.geometry.coordinates as [number, number];
      const props = feat.properties as PinProps & {
        cluster_id?: number;
        point_count?: number;
      };

      if (props.cluster && props.cluster_id !== undefined) {
        const leaves = index.getLeaves(props.cluster_id, 3) as GeoJSON.Feature<
          GeoJSON.Point,
          PinProps
        >[];
        const members = leaves.map((f) => ({
          name: f.properties.name ?? "",
          face: f.properties.face,
        }));
        const count = props.point_count ?? members.length;
        const el = buildClusterEl(members, count);
        const id = `c-${props.cluster_id}`;
        upsertMarker(
          markersRef.current.get(id),
          id,
          lon,
          lat,
          el,
          map,
          markersRef,
          () =>
            map.flyTo({
              center: [lon, lat],
              zoom: map.getZoom() + 2,
              duration: 700,
              essential: true,
            }),
        );
        active.add(id);
        return;
      }

      const key = props.personKey!;
      const loc = spread.find((s) => personKey(s) === key)!;
      if (!loc) return;
      const el = document.createElement("div");
      el.className = "fmt-marker";
      const pin = document.createElement("div");
      pin.className = `fmt-pin ${selectedKey === key ? "fmt-selected" : ""}`;
      const mount = document.createElement("div");
      mount.className = "fmt-avatar-mount";
      pin.appendChild(mount);
      mountAvatar(mount, loc);
      const lbl = document.createElement("div");
      lbl.className = `fmt-label ${selectedKey === key ? "fmt-label-show" : ""}`;
      lbl.innerHTML = `<div class="fmt-label-name">${displayName(loc)}</div><div class="fmt-label-sub">${formatRelativeTime(loc.tst)}</div>`;
      el.append(pin, lbl);
      upsertMarker(
        markersRef.current.get(key),
        key,
        lon,
        lat,
        el,
        map,
        markersRef,
        () => selectPersonFromMap(key),
      );
      active.add(key);
    });

    markersRef.current.forEach((marker, id) => {
      if (!active.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
        avatarRootsRef.current.get(id)?.unmount();
        avatarRootsRef.current.delete(id);
      }
    });
  }, [index, zoom, spread, selectedKey, selectPersonFromMap, mapReady, historyMode]);

  useEffect(() => {
    for (const loc of spread) {
      const key = personKey(loc);
      const prev = displayPos.current.get(key) ?? {
        lat: loc.displayLat,
        lon: loc.displayLon,
      };
      displayPos.current.set(key, prev);
    }

    const tick = () => {
      let moving = false;
      for (const loc of spread) {
        const key = personKey(loc);
        const cur = displayPos.current.get(key);
        if (!cur) continue;
        const nlat = smoothTowards(cur.lat, loc.displayLat, 0.18);
        const nlon = smoothTowards(cur.lon, loc.displayLon, 0.18);
        if (Math.abs(nlat - cur.lat) > 1e-7 || Math.abs(nlon - cur.lon) > 1e-7) {
          moving = true;
        }
        displayPos.current.set(key, { lat: nlat, lon: nlon });
        markersRef.current.get(key)?.setLngLat([nlon, nlat]);
      }
      if (moving) animRef.current = requestAnimationFrame(tick);
      else animRef.current = null;
    };
    if (animRef.current === null) animRef.current = requestAnimationFrame(tick);
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [spread]);

  return (
    <div
      id="fmt-map-container"
      className="relative h-full w-full bg-[var(--map-fallback)]"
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

function upsertMarker(
  existing: maplibregl.Marker | undefined,
  id: string,
  lon: number,
  lat: number,
  element: HTMLElement,
  map: maplibregl.Map,
  store: React.MutableRefObject<Map<string, maplibregl.Marker>>,
  onClick: () => void,
) {
  element.style.pointerEvents = "none";
  const hit = element.querySelector<HTMLElement>(".fmt-pin, .fmt-cluster");
  if (hit) {
    hit.style.pointerEvents = "auto";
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
    store.current.set(id, existing);
    return existing;
  }
  const marker = new maplibregl.Marker({ element, anchor: "center" })
    .setLngLat([lon, lat])
    .addTo(map);
  store.current.set(id, marker);
  return marker;
}