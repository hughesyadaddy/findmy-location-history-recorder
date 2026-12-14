"use client";

import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { endOfDay, format, startOfDay } from "date-fns";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import type { RecorderClient } from "@/lib/api/recorder";
import type { RecorderLocation } from "@/lib/api/types";
import { displayName, deviceKey } from "@/lib/api/types";
import { MAP_STYLE } from "@/lib/config";
import {
  formatDistanceMeters,
  formatDurationSeconds,
} from "@/lib/format";
import { prepareTrackPoints } from "@/lib/track/filter";
import { buildFullTimeline, type TimelineItem } from "@/lib/track/segment";
import {
  presetRange,
  type RangePreset,
  toRecorderDateParam,
} from "@/components/history/dateRanges";

type Props = {
  client: RecorderClient;
  people: RecorderLocation[];
  person: RecorderLocation;
  onPersonChange: (key: string) => void;
  onBack: () => void;
};

export function HistoryView({
  client,
  people,
  person,
  onPersonChange,
  onBack,
}: Props) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [preset, setPreset] = useState<RangePreset>("today");
  const [customDate, setCustomDate] = useState(
    format(new Date(), "yyyy-MM-dd"),
  );
  const [loading, setLoading] = useState(false);
  const [points, setPoints] = useState<RecorderLocation[]>([]);
  const [playTst, setPlayTst] = useState<number | null>(null);
  const playRef = useRef<number | null>(null);

  const range = useMemo(() => {
    if (preset === "custom") {
      const d = new Date(`${customDate}T12:00:00`);
      return { from: startOfDay(d), to: endOfDay(d) };
    }
    return presetRange(preset);
  }, [preset, customDate]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await client.fetchLocations({
        user: person.username,
        device: person.device,
        from: toRecorderDateParam(range.from),
        to: toRecorderDateParam(range.to),
        format: "json",
      });
      setPoints(data);
      if (data.length) setPlayTst(data[0].tst);
    } finally {
      setLoading(false);
    }
  }, [client, person, range]);

  useEffect(() => {
    void load();
  }, [load]);

  const { segments, filteredCount } = useMemo(
    () => prepareTrackPoints(points),
    [points],
  );

  const timelines = useMemo(() => buildFullTimeline(segments), [segments]);

  const flatPoints = useMemo(
    () => segments.flat(),
    [segments],
  );

  const lineGeoJson = useMemo((): GeoJSON.FeatureCollection => {
    const features: GeoJSON.Feature[] = segments.map((seg, i) => ({
      type: "Feature",
      properties: { segment: i },
      geometry: {
        type: "LineString",
        coordinates: seg.map((p) => [p.lon, p.lat]),
      },
    }));
    return { type: "FeatureCollection", features };
  }, [segments]);

  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;
    mapRef.current = new maplibregl.Map({
      container: mapContainer.current,
      style: MAP_STYLE,
      center: [person.lon, person.lat],
      zoom: 11,
    });
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [person.lat, person.lon]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const update = () => {
      if (!map.getSource("track")) {
        map.addSource("track", { type: "geojson", data: lineGeoJson });
        map.addLayer({
          id: "track-line",
          type: "line",
          source: "track",
          paint: {
            "line-color": "#3b82f6",
            "line-width": 4,
            "line-opacity": 0.85,
          },
          layout: { "line-cap": "round", "line-join": "round" },
        });
      } else {
        (map.getSource("track") as maplibregl.GeoJSONSource).setData(lineGeoJson);
      }

      if (flatPoints.length) {
        const bounds = new maplibregl.LngLatBounds();
        flatPoints.forEach((p) => bounds.extend([p.lon, p.lat]));
        map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 600 });
      }
    };

    if (map.isStyleLoaded()) update();
    else map.once("load", update);
  }, [lineGeoJson, flatPoints]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || playTst === null || !flatPoints.length) return;

    const markerId = "playhead";
    const pt =
      flatPoints.find((p) => p.tst >= playTst) ?? flatPoints[flatPoints.length - 1];

    if (!map.getSource(markerId)) {
      map.addSource(markerId, {
        type: "geojson",
        data: {
          type: "Feature",
          geometry: { type: "Point", coordinates: [pt.lon, pt.lat] },
          properties: {},
        },
      });
      map.addLayer({
        id: markerId,
        type: "circle",
        source: markerId,
        paint: {
          "circle-radius": 8,
          "circle-color": "#f97316",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#fff",
        },
      });
    } else {
      (map.getSource(markerId) as maplibregl.GeoJSONSource).setData({
        type: "Feature",
        geometry: { type: "Point", coordinates: [pt.lon, pt.lat] },
        properties: {},
      });
    }
  }, [playTst, flatPoints]);

  const play = () => {
    if (!flatPoints.length || playTst === null) return;
    const start = playTst;
    const end = flatPoints[flatPoints.length - 1].tst;
  const t0 = performance.now();
    const durationMs = Math.min(60_000, (end - start) * 80);

    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / durationMs);
      const tst = start + (end - start) * t;
      setPlayTst(tst);
      if (t < 1) playRef.current = requestAnimationFrame(frame);
      else playRef.current = null;
    };
    if (playRef.current) cancelAnimationFrame(playRef.current);
    playRef.current = requestAnimationFrame(frame);
  };

  const name = displayName(person);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-[var(--border)] p-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg px-2 py-1 text-sm hover:bg-[var(--surface-elevated)]"
        >
          ← Back
        </button>
        <Avatar name={name} face={person.face} size={36} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{name}</div>
          <label className="sr-only" htmlFor="history-person">
            Switch person
          </label>
          <select
            id="history-person"
            className="mt-0.5 w-full rounded border border-[var(--border)] bg-[var(--surface)] text-xs"
            value={deviceKey(person.username, person.device)}
            onChange={(e) => onPersonChange(e.target.value)}
          >
            {people
              .slice()
              .sort((a, b) => displayName(a).localeCompare(displayName(b)))
              .map((p) => (
                <option
                  key={deviceKey(p.username, p.device)}
                  value={deviceKey(p.username, p.device)}
                >
                  {displayName(p)}
                </option>
              ))}
          </select>
        </div>
      </header>

      <div className="flex flex-wrap gap-2 border-b border-[var(--border)] p-3">
        {(
          [
            ["today", "Today"],
            ["yesterday", "Yesterday"],
            ["last7", "Last 7 days"],
            ["custom", "Custom"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setPreset(id)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              preset === id
                ? "bg-[var(--accent)] text-[var(--accent-on)]"
                : "bg-[var(--surface-elevated)]"
            }`}
          >
            {label}
          </button>
        ))}
        {preset === "custom" && (
          <input
            type="date"
            value={customDate}
            onChange={(e) => setCustomDate(e.target.value)}
            className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs"
          />
        )}
      </div>

      <div ref={mapContainer} className="h-44 w-full shrink-0 md:h-52" />

      <div className="flex items-center gap-2 border-b border-[var(--border)] p-3">
        <button
          type="button"
          onClick={play}
          className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-on)]"
        >
          Play
        </button>
        <input
          type="range"
          className="flex-1"
          min={flatPoints[0]?.tst ?? 0}
          max={flatPoints[flatPoints.length - 1]?.tst ?? 1}
          value={playTst ?? flatPoints[0]?.tst ?? 0}
          onChange={(e) => setPlayTst(Number(e.target.value))}
          aria-label="Playback position"
        />
        {loading && (
          <span className="text-xs text-[var(--muted)]">Loading…</span>
        )}
        {!loading && filteredCount > 0 && (
          <span className="text-xs text-[var(--muted)]">
            Dropped {filteredCount} low-accuracy points
          </span>
        )}
      </div>

      <ol className="flex-1 overflow-y-auto p-3">
        {timelines.map((seg, segIdx) => (
          <li key={seg.segmentIndex} className="list-none">
            {segIdx > 0 && (
              <div className="my-2 rounded-lg border border-dashed border-[var(--border)] px-3 py-2 text-center text-xs text-[var(--muted)]">
                Signal gap (&gt; 30 min)
              </div>
            )}
            <ul className="list-none">
              {seg.items.map((item) => (
                <TimelineRow key={item.id} item={item} />
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}

function TimelineRow({ item }: { item: TimelineItem }) {
  if (item.kind === "stop") {
    return (
      <li className="mb-3 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-3">
        <button
          type="button"
          className="w-full text-left"
          onClick={() => {}}
        >
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
            Stop
          </div>
          <div className="font-medium">{item.placeLabel}</div>
          <div className="mt-1 text-xs text-[var(--muted)]">
            {format(new Date(item.arriveTst * 1000), "HH:mm")} –{" "}
            {format(new Date(item.leaveTst * 1000), "HH:mm")} ·{" "}
            {formatDurationSeconds(item.leaveTst - item.arriveTst)}
          </div>
        </button>
      </li>
    );
  }

  return (
    <li className="mb-3 rounded-lg border border-[var(--border)] p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
        Trip
      </div>
      <div className="text-sm">
        {formatDistanceMeters(item.distanceM)} ·{" "}
        {formatDurationSeconds(item.endTst - item.startTst)}
      </div>
      <div className="text-xs text-[var(--muted)]">
        {format(new Date(item.startTst * 1000), "HH:mm")} →{" "}
        {format(new Date(item.endTst * 1000), "HH:mm")}
      </div>
    </li>
  );
}