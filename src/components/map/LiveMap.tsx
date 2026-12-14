"use client";

import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Supercluster from "supercluster";
import { Avatar } from "@/components/ui/Avatar";
import type { RecorderLocation } from "@/lib/api/types";
import { displayName } from "@/lib/api/types";
import { MAP_STYLE } from "@/lib/config";
import { formatRelativeTime } from "@/lib/format";
import { smoothTowards } from "@/lib/map/interpolate";
import { spreadCoincident, type SpreadLocation } from "@/lib/map/spread";

export interface LiveMapHandle {
  flyTo: (lon: number, lat: number, zoom?: number) => void;
  fitAll: (locations: RecorderLocation[]) => void;
}

type Props = {
  locations: RecorderLocation[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  mapRef?: React.MutableRefObject<LiveMapHandle | null>;
};

function personKey(loc: RecorderLocation): string {
  return `${loc.username}/${loc.device}`;
}

type ClusterProps = {
  cluster: boolean;
  personKey?: string;
  name?: string;
  face?: string;
  count?: number;
  members?: { name: string; face?: string }[];
};

export function LiveMap({ locations, selectedKey, onSelect, mapRef }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const displayPos = useRef<Map<string, { lat: number; lon: number }>>(new Map());
  const [zoom, setZoom] = useState(10);
  const animRef = useRef<number | null>(null);

  const spread = useMemo(() => spreadCoincident(locations), [locations]);

  const index = useMemo(() => {
    const sc = new Supercluster<ClusterProps, ClusterProps>({
      radius: 56,
      maxZoom: 18,
    });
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
  }, [spread]);

  const flyTo = useCallback((lon: number, lat: number, z = 14) => {
    mapInstance.current?.flyTo({ center: [lon, lat], zoom: z, essential: true });
  }, []);

  const fitAll = useCallback((locs: RecorderLocation[]) => {
    if (!mapInstance.current || locs.length === 0) return;
    if (locs.length === 1) {
      flyTo(locs[0].lon, locs[0].lat, 13);
      return;
    }
    const bounds = new maplibregl.LngLatBounds();
    locs.forEach((l) => bounds.extend([l.lon, l.lat]));
    mapInstance.current.fitBounds(bounds, { padding: 80, maxZoom: 12, duration: 800 });
  }, [flyTo]);

  useEffect(() => {
    if (mapRef) {
      mapRef.current = { flyTo, fitAll };
    }
  }, [mapRef, flyTo, fitAll]);

  useEffect(() => {
    if (!containerRef.current || mapInstance.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: [-122.3321, 47.6062],
      zoom: 10,
      attributionControl: { compact: true },
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("zoom", () => setZoom(map.getZoom()));
    mapInstance.current = map;

    return () => {
      map.remove();
      mapInstance.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstance.current;
    if (!map) return;

    const bounds = map.getBounds();
    const bbox: [number, number, number, number] = [
      bounds.getWest(),
      bounds.getSouth(),
      bounds.getEast(),
      bounds.getNorth(),
    ];
    const clusters = index.getClusters(bbox, Math.floor(zoom));

    const active = new Set<string>();

    const upsertMarker = (
      id: string,
      lon: number,
      lat: number,
      element: HTMLElement,
      onClick: () => void,
    ) => {
      let marker = markersRef.current.get(id);
      if (!marker) {
        marker = new maplibregl.Marker({ element, anchor: "center" })
          .setLngLat([lon, lat])
          .addTo(map);
        markersRef.current.set(id, marker);
      } else {
        marker.setLngLat([lon, lat]);
      }
      element.onclick = (e) => {
        e.stopPropagation();
        onClick();
      };
      active.add(id);
    };

    clusters.forEach((feat) => {
      const [lon, lat] = feat.geometry.coordinates as [number, number];
      const props = feat.properties as ClusterProps & {
        cluster_id?: number;
        point_count?: number;
      };

      if (props.cluster) {
        const leaves = index.getLeaves(
          props.cluster_id!,
          4,
        ) as GeoJSON.Feature<GeoJSON.Point, ClusterProps>[];
        const members = leaves.map((f) => ({
          name: f.properties.name ?? "",
          face: f.properties.face,
        }));
        const el = document.createElement("div");
        el.className = "fmt-marker fmt-cluster-wrap";
        const inner = document.createElement("div");
        inner.className = "fmt-cluster";
        const stack = document.createElement("div");
        stack.className = "fmt-stack";
        members.forEach((m, i) => {
          const face = document.createElement("div");
          face.className = "fmt-stack-item";
          face.style.setProperty("--i", String(i));
          face.title = m.name;
          stack.appendChild(face);
        });
        const count = document.createElement("span");
        count.className = "fmt-cluster-count";
        count.textContent = String(props.point_count ?? leaves.length);
        inner.append(stack, count);
        el.appendChild(inner);
        upsertMarker(`c-${props.cluster_id}`, lon, lat, el, () => {
          map.flyTo({ center: [lon, lat], zoom: map.getZoom() + 2, essential: true });
        });
      } else {
        const key = props.personKey!;
        const loc = spread.find((s) => personKey(s) === key) as SpreadLocation;
        const label = props.name ?? key;
        const sub = loc ? formatRelativeTime(loc.tst) : "";
        const el = document.createElement("div");
        el.className = "fmt-marker";
        const pin = document.createElement("div");
        pin.className = `fmt-pin ${selectedKey === key ? "fmt-selected" : ""}`;
        const avatarMount = document.createElement("div");
        avatarMount.className = "fmt-avatar-mount";
        avatarMount.dataset.key = key;
        pin.appendChild(avatarMount);
        const lbl = document.createElement("div");
        lbl.className = `fmt-label ${selectedKey === key ? "fmt-label-show" : ""}`;
        lbl.innerHTML = `<div class="fmt-label-name">${label}</div><div class="fmt-label-sub">${sub}</div>`;
        el.append(pin, lbl);
        upsertMarker(key, lon, lat, el, () => onSelect(key));
      }
    });

    markersRef.current.forEach((marker, id) => {
      if (!active.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    });
  }, [index, zoom, spread, selectedKey, onSelect]);

  useEffect(() => {
    const map = mapInstance.current;
    if (!map) return;
    const onMove = () => setZoom(map.getZoom());
    map.on("moveend", onMove);
    return () => {
      map.off("moveend", onMove);
    };
  }, []);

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
        if (
          Math.abs(nlat - cur.lat) > 1e-7 ||
          Math.abs(nlon - cur.lon) > 1e-7
        ) {
          moving = true;
        }
        displayPos.current.set(key, { lat: nlat, lon: nlon });
        const marker = markersRef.current.get(key);
        if (marker) marker.setLngLat([nlon, nlat]);
      }
      if (moving) animRef.current = requestAnimationFrame(tick);
      else animRef.current = null;
    };

    if (animRef.current === null) {
      animRef.current = requestAnimationFrame(tick);
    }
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [spread]);

  useEffect(() => {
    const mounts = document.querySelectorAll(".fmt-avatar-mount");
    mounts.forEach((mount) => {
      const key = (mount as HTMLElement).dataset.key;
      if (!key || (mount as HTMLElement).dataset.mounted === "1") return;
      const loc = spread.find((s) => personKey(s) === key);
      if (!loc) return;
      (mount as HTMLElement).dataset.mounted = "1";
      import("react-dom/client").then(({ createRoot }) => {
        const root = createRoot(mount);
        root.render(
          <Avatar name={displayName(loc)} face={loc.face} size={44} />,
        );
      });
    });
  }, [spread, zoom, selectedKey]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" role="application" aria-label="Live map" />
    </div>
  );
}