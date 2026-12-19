"use client";

import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Supercluster from "supercluster";
import type {
  RecorderLocation,
  TrackerMapHandle,
  TrackerMapProps,
} from "@/types/contracts";
import { detectMockMode, isMockEnabled } from "@/lib/config";
import { createMap } from "@/lib/map/createMap";
import {
  C2_ABYSS,
  C2_AMBER,
  C2_NAVY,
  C2_SEA_GLASS,
  C2_SKY,
  FORBIDDEN_ROUTE_DOT_LAYERS,
  LAYER,
  SOURCE,
} from "@/lib/map/constants";
import {
  buildHotspotsGeoJson,
  buildStopsGeoJson,
  buildTripsGeoJson,
  computeAnalysisBounds,
} from "@/lib/map/geojson";
import { mapFitPadding } from "@/lib/map/fitPadding";
import { resolveMapStyle } from "@/lib/map/style";

function personKey(loc: RecorderLocation): string {
  return `${loc.username}/${loc.device}`;
}

function displayName(loc: RecorderLocation): string {
  return loc.name?.trim() || `${loc.username}/${loc.device}`;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
  }
  return (name.slice(0, 2) || "?").toUpperCase();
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
  hasIntermediateRouteDots: () => boolean;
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
  onTimelineSelect,
  mobileSheetHeightPx = 0,
  mobileLayout = false,
  onMobileMapBackgroundTap,
  onMobileHistoryFeatureTap,
  onMobileLiveMarkerTap,
  onMobileMapUserGesture,
}: TrackerMapProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const mapInstance = useRef<maplibregl.Map | null>(null);
    const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
    const [zoom, setZoom] = useState(10);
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
    const analysisFitKeyRef = useRef<string | null>(null);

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

    const selectPersonFromMap = useCallback(
      (key: string) => {
        onSelect(key);
        if (mobileLayoutRef.current) {
          onMobileLiveMarkerTapRef.current?.();
        }
      },
      [onSelect],
    );

    const getPadding = useCallback(
      () =>
        mapFitPadding(
          { bottom: mobileSheetHeightPx },
          { mobile: mobileLayout },
        ),
      [mobileLayout, mobileSheetHeightPx],
    );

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
            padding: getPadding(),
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
          padding: getPadding(),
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

    useEffect(() => {
      const handle: TrackerMapHandle = {
        fitAll: fitAllImpl,
        flyToPerson,
        flyToStop,
      };
      if (mapRef) mapRef.current = handle;
      return () => {
        if (mapRef?.current === handle) mapRef.current = null;
      };
    }, [mapRef, fitAllImpl, flyToPerson, flyToStop]);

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
      const debug: FmtMapDebug = {
        tripLineColor: C2_SKY,
        getLayerIds: () => map.getStyle().layers?.map((l) => l.id) ?? [],
        hasHotspotLayer: () => Boolean(map.getLayer(LAYER.hotspotsGlow)),
        hasTripLineLayer: () => Boolean(map.getLayer(LAYER.tripsLine)),
        hasIntermediateRouteDots: () => {
          const ids = debug.getLayerIds();
          return FORBIDDEN_ROUTE_DOT_LAYERS.some((id) => ids.includes(id));
        },
        getSources: () => Object.keys(map.getStyle().sources ?? {}),
      };
      window.__FMT_MAP_DEBUG__ = debug;
    }, []);

    useEffect(() => {
      if (!containerRef.current || mapInstance.current) return;
      let cancelled = false;
      void createMap(
        containerRef.current,
        resolveMapStyle({ mock: detectMockMode() }),
      ).then((map) => {
        if (cancelled) {
          map.remove();
          return;
        }
        mapInstance.current = map;
        window.__fmtMapInstance = map;
        installDebugHook(map);
        setMapReady(true);
        const syncZoom = () => setZoom(map.getZoom());
        map.on("zoom", syncZoom);
        map.on("moveend", syncZoom);
        map.on("moveend", () => {
          if (isProgrammaticMoveRef.current) {
            isProgrammaticMoveRef.current = false;
          }
        });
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
      };
    }, [installDebugHook]);

    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady) return;
      map.resize();
    }, [mapReady, mobileSheetHeightPx, mobileLayout]);

    const removeHistoryLayers = useCallback((map: maplibregl.Map) => {
      for (const id of [
        LAYER.stopsSelectedRing,
        LAYER.stopsBubble,
        LAYER.tripsSelectedGlow,
        LAYER.tripsLine,
        LAYER.hotspotsGlow,
      ]) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      for (const id of [SOURCE.stops, SOURCE.trips, SOURCE.hotspots]) {
        if (map.getSource(id)) map.removeSource(id);
      }
    }, []);

    const syncHistoryLayers = useCallback(() => {
      const map = mapInstance.current;
      if (!map || !historyMode || !analysis) return;

      const hotspots = buildHotspotsGeoJson(analysis.hotspots);
      const stops = buildStopsGeoJson(analysis.stops, {
        selectedId: selectedTimelineId,
      });
      const trips = buildTripsGeoJson(
        analysis.trips,
        historyLocations,
        selectedTimelineId,
      );

      const apply = () => {
        removeHistoryLayers(map);

        map.addSource(SOURCE.hotspots, { type: "geojson", data: hotspots });
        map.addLayer({
          id: LAYER.hotspotsGlow,
          type: "circle",
          source: SOURCE.hotspots,
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["get", "heatIntensity"],
              0.15,
              18,
              1,
              52,
            ],
            "circle-color": C2_SEA_GLASS,
            "circle-opacity": [
              "interpolate",
              ["linear"],
              ["get", "heatIntensity"],
              0.15,
              0.12,
              1,
              0.38,
            ],
            "circle-blur": 0.85,
          },
        });

        map.addSource(SOURCE.trips, { type: "geojson", data: trips });
        map.addLayer({
          id: LAYER.tripsLine,
          type: "line",
          source: SOURCE.trips,
          paint: {
            "line-color": C2_SKY,
            "line-width": [
              "case",
              ["==", ["get", "selected"], true],
              5.5,
              3.5,
            ],
            "line-opacity": 0.92,
          },
          layout: { "line-cap": "round", "line-join": "round" },
        });
        map.addLayer({
          id: LAYER.tripsSelectedGlow,
          type: "line",
          source: SOURCE.trips,
          filter: ["==", ["get", "selected"], true],
          paint: {
            "line-color": C2_AMBER,
            "line-width": 9,
            "line-opacity": 0.45,
            "line-blur": 1.2,
          },
          layout: { "line-cap": "round", "line-join": "round" },
        });

        map.addSource(SOURCE.stops, { type: "geojson", data: stops });
        map.addLayer({
          id: LAYER.stopsBubble,
          type: "circle",
          source: SOURCE.stops,
          paint: {
            "circle-radius": ["get", "bubbleRadius"],
            "circle-color": C2_SEA_GLASS,
            "circle-stroke-width": 2,
            "circle-stroke-color": C2_ABYSS,
            "circle-opacity": 0.92,
          },
        });
        map.addLayer({
          id: LAYER.stopsSelectedRing,
          type: "circle",
          source: SOURCE.stops,
          filter: ["==", ["get", "selected"], true],
          paint: {
            "circle-radius": ["+", ["get", "bubbleRadius"], 8],
            "circle-color": C2_AMBER,
            "circle-opacity": 0.35,
            "circle-blur": 0.5,
            "circle-stroke-width": 3,
            "circle-stroke-color": C2_AMBER,
          },
        });

        installDebugHook(map);
      };

      if (map.isStyleLoaded()) apply();
      else map.once("idle", apply);
    }, [
      analysis,
      historyLocations,
      historyMode,
      installDebugHook,
      removeHistoryLayers,
      selectedTimelineId,
    ]);

    const historyVisualKey = useMemo(() => {
      if (!analysis) return "";
      return `${analysis.deviceKey}:${analysis.fromTst}:${analysis.toTst}:${selectedTimelineId ?? ""}`;
    }, [analysis, selectedTimelineId]);

    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady) return;
      if (historyMode && analysis) {
        syncHistoryLayers();
      } else {
        removeHistoryLayers(map);
        analysisFitKeyRef.current = null;
      }
    }, [
      analysis,
      historyMode,
      historyVisualKey,
      mapReady,
      removeHistoryLayers,
      syncHistoryLayers,
    ]);

    useEffect(() => {
      if (!mapReady || !historyMode || !analysis) return;
      if (analysisFitKeyRef.current === historyVisualKey) return;
      analysisFitKeyRef.current = historyVisualKey;
      const bounds = computeAnalysisBounds(analysis, historyLocations);
      const map = mapInstance.current;
      if (!map || !bounds) return;
      runProgrammaticCamera(() => {
        map.fitBounds(bounds, {
          padding: getPadding(),
          maxZoom: 14,
          duration: 900,
        });
      });
    }, [
      analysis,
      getPadding,
      historyLocations,
      historyMode,
      historyVisualKey,
      mapReady,
      runProgrammaticCamera,
    ]);

    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady || !historyMode || !analysis) return;

      const onStopClick = (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        const id = feat?.properties?.id as string | undefined;
        if (!id) return;
        e.preventDefault();
        historyFeatureClickAtRef.current = performance.now();
        onTimelineSelectRef.current({ kind: "stop", id });
        if (mobileLayoutRef.current) {
          onMobileHistoryFeatureTapRef.current?.();
        }
      };

      const onTripClick = (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        const id = feat?.properties?.id as string | undefined;
        if (!id) return;
        e.preventDefault();
        historyFeatureClickAtRef.current = performance.now();
        onTimelineSelectRef.current({ kind: "trip", id });
        if (mobileLayoutRef.current) {
          onMobileHistoryFeatureTapRef.current?.();
        }
      };

      const onEnter = () => {
        map.getCanvas().style.cursor = "pointer";
      };
      const onLeave = () => {
        map.getCanvas().style.cursor = "";
      };

      map.on("click", LAYER.stopsBubble, onStopClick);
      map.on("click", LAYER.tripsLine, onTripClick);
      map.on("mouseenter", LAYER.stopsBubble, onEnter);
      map.on("mouseleave", LAYER.stopsBubble, onLeave);
      map.on("mouseenter", LAYER.tripsLine, onEnter);
      map.on("mouseleave", LAYER.tripsLine, onLeave);

      return () => {
        map.off("click", LAYER.stopsBubble, onStopClick);
        map.off("click", LAYER.tripsLine, onTripClick);
        map.off("mouseenter", LAYER.stopsBubble, onEnter);
        map.off("mouseleave", LAYER.stopsBubble, onLeave);
        map.off("mouseenter", LAYER.tripsLine, onEnter);
        map.off("mouseleave", LAYER.tripsLine, onLeave);
      };
    }, [analysis, historyMode, mapReady]);

    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady) return;

      const onMapClick = (e: maplibregl.MapMouseEvent) => {
        if (performance.now() - historyFeatureClickAtRef.current < 400) return;
        const feats = map.queryRenderedFeatures(e.point, {
          layers: [LAYER.stopsBubble, LAYER.tripsLine],
        });
        if (feats.length) return;
        if (mobileLayoutRef.current) {
          onMobileMapBackgroundTapRef.current?.();
        }
      };
      map.on("click", onMapClick);
      return () => {
        map.off("click", onMapClick);
      };
    }, [mapReady]);

    useEffect(() => {
      const map = mapInstance.current;
      if (!map || !mapReady) return;

      const onUserGesture = (e: maplibregl.MapLibreEvent) => {
        if (!e.originalEvent) return;
        if (isProgrammaticMoveRef.current) return;
        onMobileMapUserGestureRef.current?.();
      };

      map.on("dragstart", onUserGesture);
      map.on("zoomstart", onUserGesture);
      map.on("rotatestart", onUserGesture);
      map.on("touchstart", onUserGesture);
      return () => {
        map.off("dragstart", onUserGesture);
        map.off("zoomstart", onUserGesture);
        map.off("rotatestart", onUserGesture);
        map.off("touchstart", onUserGesture);
      };
    }, [mapReady]);

    const buildPinEl = useCallback(
      (loc: SpreadLoc, selected: boolean) => {
        const el = document.createElement("div");
        el.className = "fmt-marker";
        el.dataset.testid = "tracker-person-marker";
        const pin = document.createElement("div");
        pin.className = selected ? "fmt-pin-selected" : "fmt-pin";
        pin.style.cssText = [
          "width:36px;height:36px;border-radius:9999px;display:flex;align-items:center;justify-content:center;",
          `border:2px solid ${selected ? C2_AMBER : C2_SEA_GLASS};`,
          `background:linear-gradient(145deg, ${C2_NAVY}, ${C2_ABYSS});`,
          "box-shadow:0 4px 14px rgba(0,0,0,0.45);position:relative;",
        ].join("");
        if (loc.face) {
          const img = document.createElement("img");
          img.src = loc.face.startsWith("data:")
            ? loc.face
            : `data:image/jpeg;base64,${loc.face}`;
          img.alt = "";
          img.style.cssText =
            "width:30px;height:30px;border-radius:9999px;object-fit:cover;";
          pin.appendChild(img);
        } else {
          const span = document.createElement("span");
          span.textContent = initials(displayName(loc));
          span.style.cssText = `font:700 12px system-ui;color:${C2_SEA_GLASS}`;
          pin.appendChild(span);
        }
        if (isLocationFresh(loc.tst)) {
          const dot = document.createElement("span");
          dot.style.cssText = [
            "position:absolute;right:0;bottom:0;width:10px;height:10px;border-radius:9999px;",
            "background:#3ccf7f;border:2px solid #06101F;",
          ].join("");
          pin.appendChild(dot);
        }
        el.appendChild(pin);
        return el;
      },
      [],
    );

    const buildClusterEl = useCallback((count: number) => {
      const el = document.createElement("div");
      el.dataset.testid = "tracker-cluster-marker";
      const cluster = document.createElement("div");
      cluster.style.cssText = [
        "min-width:40px;height:40px;padding:0 10px;border-radius:9999px;",
        "display:flex;align-items:center;justify-content:center;",
        `background:linear-gradient(145deg, ${C2_SEA_GLASS}, #1a8f86);`,
        `color:${C2_ABYSS};font:800 13px system-ui;`,
        "box-shadow:0 4px 16px rgba(43,212,200,0.35);",
      ].join("");
      cluster.textContent = String(count);
      el.appendChild(cluster);
      return el;
    }, []);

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
          existing.remove();
          markersRef.current.delete(id);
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

      if (historyMode && selectedKey) {
        markersRef.current.forEach((m, id) => {
          if (!id.startsWith("live-")) return;
          m.remove();
          markersRef.current.delete(id);
        });
        const loc = spread[0];
        if (loc) {
          const el = buildPinEl(loc, true);
          upsertMarker(
            markersRef.current.get(`live-${personKey(loc)}`),
            `live-${personKey(loc)}`,
            loc.displayLon,
            loc.displayLat,
            el,
            map,
            () => selectPersonFromMap(personKey(loc)),
          );
        }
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
        const el = buildPinEl(loc, selectedKey === key);
        upsertMarker(
          markersRef.current.get(key),
          key,
          lon,
          lat,
          el,
          map,
          () => selectPersonFromMap(key),
        );
        active.add(key);
      });

      markersRef.current.forEach((marker, id) => {
        if (!active.has(id) && !id.startsWith("live-")) {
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
      zoom,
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