"use client";

import { format } from "date-fns";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { getRecorderClient } from "@/lib/api/client";
import { isMockEnabled } from "@/lib/config";
import type { RecorderLocation } from "@/lib/api/types";
import { displayName, deviceKey } from "@/lib/api/types";
import {
  formatDistanceMeters,
  formatDurationSeconds,
  formatRelativeTime,
} from "@/lib/format";
import { prepareTrackPoints } from "@/lib/track/filter";
import { buildFullTimeline, type TimelineItem } from "@/lib/track/segment";
import {
  presetRange,
  type RangePreset,
  toRecorderDateParam,
} from "@/components/history/dateRanges";
import type { HistoryOverlay } from "@/components/map/TrackerMap";

type Props = {
  people: RecorderLocation[];
  person: RecorderLocation;
  onPersonChange: (key: string) => void;
  onBack: () => void;
  onHistoryLoaded: (overlay: HistoryOverlay | null) => void;
  onPlayTstChange: (tst: number | null) => void;
  playTst: number | null;
};

export function HistoryPanel({
  people,
  person,
  onPersonChange,
  onBack,
  onHistoryLoaded,
  onPlayTstChange,
  playTst,
}: Props) {
  const [preset, setPreset] = useState<RangePreset>("today");
  const [customDate, setCustomDate] = useState(
    format(new Date(), "yyyy-MM-dd"),
  );
  const [loading, setLoading] = useState(false);
  const [points, setPoints] = useState<RecorderLocation[]>([]);
  const playRef = useRef<number | null>(null);

  const range = useMemo(() => presetRange(preset, customDate), [preset, customDate]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const from = toRecorderDateParam(range.from);
      const to = toRecorderDateParam(range.to);
      const data = await getRecorderClient(isMockEnabled()).fetchLocations({
        user: person.username,
        device: person.device,
        from,
        to,
        format: "json",
      });
      setPoints(data);
      if (data.length) onPlayTstChange(data[0].tst);
    } catch {
      setPoints([]);
    } finally {
      setLoading(false);
    }
  }, [person, range, onPlayTstChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const { segments, filteredCount } = useMemo(
    () => prepareTrackPoints(points),
    [points],
  );

  const timelines = useMemo(() => buildFullTimeline(segments), [segments]);
  const flatPoints = useMemo(() => segments.flat(), [segments]);

  useEffect(() => {
    if (!segments.length || !flatPoints.length) {
      onHistoryLoaded(null);
      return;
    }
    onHistoryLoaded({ segments, playTst: playTst ?? flatPoints[0].tst });
    // playTst updates are merged in parent; only refresh overlay when track changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, flatPoints.length]);

  useEffect(
    () => () => {
      if (playRef.current) cancelAnimationFrame(playRef.current);
    },
    [],
  );

  const play = () => {
    if (!flatPoints.length || playTst === null) return;
    const start = playTst;
    const end = flatPoints[flatPoints.length - 1].tst;
    const t0 = performance.now();
    const durationMs = Math.min(45_000, Math.max(8000, (end - start) * 60));

    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / durationMs);
      onPlayTstChange(start + (end - start) * t);
      if (t < 1) playRef.current = requestAnimationFrame(frame);
    };
    if (playRef.current) cancelAnimationFrame(playRef.current);
    playRef.current = requestAnimationFrame(frame);
  };

  const name = displayName(person);

  const historyReady = !loading && flatPoints.length > 0;

  return (
    <div
      className="flex h-full flex-col"
      data-history-ready={historyReady ? "true" : "false"}
    >
      <div className="flex items-center gap-3 px-4 pb-3 pt-1">
        <button
          type="button"
          onClick={onBack}
          className="fmt-icon-btn"
          aria-label="Back to people"
        >
          ←
        </button>
        <Avatar name={name} face={person.face} size={44} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold tracking-tight">{name}</p>
          <p className="text-xs text-[var(--muted)]">Location history</p>
        </div>
      </div>

      <div className="px-4 pb-3">
        <label className="sr-only" htmlFor="history-person">
          Switch person
        </label>
        <select
          id="history-person"
          className="fmt-select w-full"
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

      <div className="flex flex-wrap gap-2 px-4 pb-3">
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
            className={`fmt-chip ${preset === id ? "fmt-chip-active" : ""}`}
          >
            {label}
          </button>
        ))}
        {preset === "custom" && (
          <input
            type="date"
            value={customDate}
            onChange={(e) => setCustomDate(e.target.value)}
            className="fmt-select text-xs"
          />
        )}
      </div>

      <div className="border-y border-[var(--border)] bg-[var(--surface-elevated)] px-4 py-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={play} className="fmt-primary-btn text-xs">
            ▶ Play
          </button>
          <input
            type="range"
            className="min-w-0 flex-1 accent-[var(--accent)]"
            min={flatPoints[0]?.tst ?? 0}
            max={flatPoints[flatPoints.length - 1]?.tst ?? 1}
            value={playTst ?? flatPoints[0]?.tst ?? 0}
            disabled={!flatPoints.length}
            onChange={(e) => onPlayTstChange(Number(e.target.value))}
            aria-label="Playback position"
          />
        </div>
        <p className="mt-2 text-xs text-[var(--muted)]">
          {loading && "Loading track…"}
          {!loading && !flatPoints.length && "No track points for this range."}
          {!loading && flatPoints.length > 0 && (
            <>
              {flatPoints.length} points
              {filteredCount > 0 && ` · dropped ${filteredCount} inaccurate`}
              {" · "}
              {formatRelativeTime(person.tst)}
            </>
          )}
        </p>
      </div>

      <ol className="fmt-scroll flex-1 list-none space-y-0 px-3 py-3">
        {timelines.map((seg, segIdx) => (
          <li key={seg.segmentIndex}>
            {segIdx > 0 && (
              <div className="fmt-gap-banner">
                Signal gap (&gt; 30 min)
              </div>
            )}
            {seg.items.map((item) => (
              <TimelineRow key={item.id} item={item} />
            ))}
          </li>
        ))}
      </ol>
    </div>
  );
}

function TimelineRow({ item }: { item: TimelineItem }) {
  if (item.kind === "stop") {
    return (
      <li className="fmt-timeline-card mb-2">
        <p className="fmt-timeline-kind">Stop</p>
        <p className="font-medium leading-snug">{item.placeLabel}</p>
        <p className="mt-1 text-xs text-[var(--muted)]">
          {format(new Date(item.arriveTst * 1000), "h:mm a")} –{" "}
          {format(new Date(item.leaveTst * 1000), "h:mm a")} ·{" "}
          {formatDurationSeconds(item.leaveTst - item.arriveTst)}
        </p>
      </li>
    );
  }

  return (
    <li className="fmt-timeline-card mb-2 border-dashed">
      <p className="fmt-timeline-kind">Trip</p>
      <p className="text-sm font-medium">
        {formatDistanceMeters(item.distanceM)} ·{" "}
        {formatDurationSeconds(item.endTst - item.startTst)}
      </p>
      <p className="text-xs text-[var(--muted)]">
        {format(new Date(item.startTst * 1000), "h:mm a")} →{" "}
        {format(new Date(item.endTst * 1000), "h:mm a")}
      </p>
    </li>
  );
}