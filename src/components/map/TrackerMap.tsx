"use client";

import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Supercluster from "supercluster";
import { createRoot, type Root } from "react-dom/client";
import { Avatar } from "@/components/ui/Avatar";
import type { RecorderLocation } from "@/lib/api/types";
import { displayName } from "@/lib/api/types";
import { mapStyleForColorScheme } from "@/lib/config";
import { faceDataUrl } from "@/lib/format";
import { formatRelativeTime } from "@/lib/format";
import { createMap } from "@/lib/map/createMap";
import { smoothTowards } from "@/lib/map/interpolate";
import { spreadCoincident, type SpreadLocation } from "@/lib/map/spread";
import type { TrackPoint } from "@/lib/track/filter";

export interface TrackerMapHandle {
  flyTo: (lon: number, lat: number, zoom?: number) => void;
  fitAll: (locations: RecorderLocation[]) => void;
  fitTrack: (segments: TrackPoint[][]) => void;
}

export type HistoryOverlay = {
  segments: TrackPoint[][];
  playTst: number | null;
};

type Props = {
  locations: RecorderLocation[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  mapRef?: React.MutableRefObject<TrackerMapHandle | null>;
  historyMode: boolean;
  history: HistoryOverlay | null;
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

export function TrackerMap({
  locations,
  selectedKey,
  onSelect,
  mapRef,
  historyMode,
  history,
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

  const flyTo = useCallback((lon: number, lat: number, z = 14) => {
    mapInstance.current?.flyTo({
      center: [lon, lat],
      zoom: z,
      duration: 1400,
      essential: true,
      curve: 1.35,
    });
  }, []);

  const fitAll = useCallback((locs: RecorderLocation[]) => {
    const map = mapInstance.current;
    if (!map || locs.length === 0) return;
    if (locs.length === 1) {
      flyTo(locs[0].lon, locs[0].lat, 13);
      return;
    }
    const bounds = new maplibregl.LngLatBounds();
    locs.forEach((l) => bounds.extend([l.lon, l.lat]));
    map.fitBounds(bounds, { padding: { top: 80, bottom: 120, left: 48, right: 400 }, maxZoom: 11, duration: 900 });
  }, [flyTo]);

  const fitTrack = useCallback((segments: TrackPoint[][]) => {
    const map = mapInstance.current;
    const flat = segments.flat();
    if (!map || flat.length === 0) return;
    const bounds = new maplibregl.LngLatBounds();
    flat.forEach((p) => bounds.extend([p.lon, p.lat]));
    map.fitBounds(bounds, { padding: { top: 72, bottom: 200, left: 56, right: 400 }, maxZoom: 14, duration: 900 });
  }, []);

  useEffect(() => {
    if (mapRef) {
      mapRef.current = { flyTo, fitAll, fitTrack };
    }
  }, [mapRef, flyTo, fitAll, fitTrack]);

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
      setMapReady(true);
      map.on("zoom", () => setZoom(map.getZoom()));
      map.on("moveend", () => setZoom(map.getZoom()));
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

  const syncTrackLayers = useCallback(() => {
    const map = mapInstance.current;
    if (!map || !history?.segments.length) return;

    const geojson: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: history.segments.map((seg, i) => ({
        type: "Feature",
        properties: { i },
        geometry: {
          type: "LineString",
          coordinates: seg.map((p) => [p.lon, p.lat]),
        },
      })),
    };

    const apply = () => {
      if (map.getLayer(TRACK_LAYER)) map.removeLayer(TRACK_LAYER);
      if (map.getSource(TRACK_SOURCE)) map.removeSource(TRACK_SOURCE);
      map.addSource(TRACK_SOURCE, { type: "geojson", data: geojson });
      map.addLayer({
        id: TRACK_LAYER,
        type: "line",
        source: TRACK_SOURCE,
        paint: {
          "line-color": dark.current ? "#60a5fa" : "#2563eb",
          "line-width": 5,
          "line-opacity": 0.9,
        },
        layout: { "line-cap": "round", "line-join": "round" },
      });
    };

    if (map.isStyleLoaded()) apply();
    else map.once("idle", apply);
  }, [history]);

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
    if (historyMode && history) {
      syncTrackLayers();
      fitTrack(history.segments);
    } else {
      const map = mapInstance.current;
      if (map?.getLayer(TRACK_LAYER)) map.removeLayer(TRACK_LAYER);
      if (map?.getSource(TRACK_SOURCE)) map.removeSource(TRACK_SOURCE);
    }
  }, [historyMode, history, mapReady, syncTrackLayers, fitTrack]);

  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !historyMode || !history?.playTst) return;
    const flat = history.segments.flat();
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

  const mountAvatar = (mount: HTMLElement, loc: SpreadLocation) => {
    const key = personKey(loc);
    let root = avatarRootsRef.current.get(key);
    if (!root) {
      root = createRoot(mount);
      avatarRootsRef.current.set(key, root);
    }
    root.render(<Avatar name={displayName(loc)} face={loc.face} size={46} />);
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
        img.width = 30;
        img.height = 30;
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
          () => onSelect(key),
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
        () => onSelect(key),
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
  }, [index, zoom, spread, selectedKey, onSelect, mapReady, historyMode]);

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
    <div className="relative h-full w-full bg-[var(--map-fallback)]">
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
  element.onclick = (e) => {
    e.stopPropagation();
    onClick();
  };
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