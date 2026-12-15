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
import { formatTstClock } from "@/lib/time";
import { prepareTrackPoints } from "@/lib/track/filter";
import {
  buildHistoryTimeline,
  type TimelineItem,
} from "@/lib/track/segment";
import {
  filterLocationsToRange,
  presetHistoryRange,
  type RangePreset,
} from "@/components/history/dateRanges";
import type { HistorySelection } from "@/lib/history/timelineSelection";
import { toggleSelection } from "@/lib/history/timelineSelection";
import type { HistoryTrackPayload } from "@/components/map/TrackerMap";

type Props = {
  people: RecorderLocation[];
  person: RecorderLocation;
  onPersonChange: (key: string) => void;
  onBack: () => void;
  onHistoryLoaded: (overlay: HistoryTrackPayload | null) => void;
  onPlayTstChange: (tst: number | null) => void;
  playTst: number | null;
  selection: HistorySelection | null;
  onSelectionChange: (selection: HistorySelection | null) => void;
  /** Scroll the selected timeline row into view (e.g. map pick on mobile). */
  scrollToSelectionKey?: string | null;
};

export function HistoryPanel({
  people,
  person,
  onPersonChange,
  onBack,
  onHistoryLoaded,
  onPlayTstChange,
  playTst,
  selection,
  onSelectionChange,
  scrollToSelectionKey,
}: Props) {
  const [preset, setPreset] = useState<RangePreset>("today");
  const [customDate, setCustomDate] = useState(
    format(new Date(), "yyyy-MM-dd"),
  );
  const [loading, setLoading] = useState(false);
  const [points, setPoints] = useState<RecorderLocation[]>([]);
  const playRef = useRef<number | null>(null);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const range = useMemo(
    () => presetHistoryRange(preset, customDate),
    [preset, customDate],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getRecorderClient(isMockEnabled()).fetchLocations({
        user: person.username,
        device: person.device,
        from: range.apiFrom,
        to: range.apiTo,
        format: "json",
      });
      setPoints(filterLocationsToRange(data, range));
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

  const { points: trackPoints, legs, filteredCount } = useMemo(
    () => prepareTrackPoints(points),
    [points],
  );

  const timeline = useMemo(
    () => buildHistoryTimeline(trackPoints),
    [trackPoints],
  );

  useEffect(() => {
    if (!trackPoints.length) {
      onHistoryLoaded(null);
      return;
    }
    onHistoryLoaded({
      points: trackPoints,
      legs,
      timeline,
      playTst: playTst ?? trackPoints[0].tst,
    });
    // playTst updates are merged in parent; only refresh overlay when track changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackPoints, legs, timeline]);

  useEffect(() => {
    onSelectionChange(null);
  }, [preset, customDate, person.username, person.device, onSelectionChange]);

  useEffect(() => {
    if (!scrollToSelectionKey) return;
    const btn = rowRefs.current.get(scrollToSelectionKey);
    btn?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [scrollToSelectionKey]);

  useEffect(
    () => () => {
      if (playRef.current) cancelAnimationFrame(playRef.current);
    },
    [],
  );

  const play = () => {
    if (!trackPoints.length || playTst === null) return;
    const start = playTst;
    const end = trackPoints[trackPoints.length - 1].tst;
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

  const historyReady = !loading && trackPoints.length > 0;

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
            min={trackPoints[0]?.tst ?? 0}
            max={trackPoints[trackPoints.length - 1]?.tst ?? 1}
            value={playTst ?? trackPoints[0]?.tst ?? 0}
            disabled={!trackPoints.length}
            onChange={(e) => {
              onSelectionChange(null);
              onPlayTstChange(Number(e.target.value));
            }}
            aria-label="Playback position"
          />
        </div>
        <p className="mt-2 text-xs text-[var(--muted)]">
          {loading && "Loading track…"}
          {!loading && !trackPoints.length && "No track points for this range."}
          {!loading && trackPoints.length > 0 && (
            <>
              {trackPoints.length} points
              {filteredCount > 0 && ` · dropped ${filteredCount} inaccurate`}
              {" · "}
              {formatRelativeTime(person.tst)}
            </>
          )}
        </p>
      </div>

      <ol className="fmt-scroll flex-1 list-none space-y-0 px-3 py-3">
        {timeline.map((item) => (
          <TimelineRow
            key={item.id}
            item={item}
            selected={
              selection?.id === item.id && selection.kind === item.kind
            }
            registerRef={(el) => {
              const mapKey = `${item.kind}:${item.id}`;
              if (el) rowRefs.current.set(mapKey, el);
              else rowRefs.current.delete(mapKey);
            }}
            onPress={() => {
              if (item.kind === "signalGap" || item.kind === "stop" || item.kind === "trip") {
                onSelectionChange(
                  toggleSelection(selection, {
                    kind: item.kind,
                    id: item.id,
                  }),
                );
              }
            }}
          />
        ))}
      </ol>
    </div>
  );
}

function TimelineRow({
  item,
  selected,
  onPress,
  registerRef,
}: {
  item: TimelineItem;
  selected: boolean;
  onPress: () => void;
  registerRef: (el: HTMLButtonElement | null) => void;
}) {
  const rowKey = `${item.kind}:${item.id}`;

  if (item.kind === "stop") {
    return (
      <li>
        <button
          type="button"
          ref={registerRef}
          data-timeline-key={rowKey}
          aria-pressed={selected}
          className={`fmt-timeline-card fmt-timeline-selectable ${selected ? "fmt-timeline-selected" : ""}`}
          onClick={onPress}
        >
          <p className="text-sm font-medium leading-snug">
            Stop · {formatTstClock(item.arriveTst)} –{" "}
            {formatTstClock(item.leaveTst)} ·{" "}
            {formatDurationSeconds(item.leaveTst - item.arriveTst)}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">{item.placeLabel}</p>
        </button>
      </li>
    );
  }

  if (item.kind === "signalGap") {
    return (
      <li>
        <button
          type="button"
          ref={registerRef}
          data-timeline-key={rowKey}
          aria-pressed={selected}
          className={`fmt-timeline-card fmt-timeline-selectable border-dashed py-2 ${selected ? "fmt-timeline-selected" : ""}`}
          onClick={onPress}
        >
          <p className="text-sm text-[var(--muted)]">
            No signal {formatTstClock(item.startTst)}–
            {formatTstClock(item.endTst)} · moved{" "}
            {formatDistanceMeters(item.distanceM)}
          </p>
        </button>
      </li>
    );
  }

  return (
    <li>
      <button
        type="button"
        ref={registerRef}
        data-timeline-key={rowKey}
        aria-pressed={selected}
        className={`fmt-timeline-card fmt-timeline-selectable ${selected ? "fmt-timeline-selected" : ""}`}
        onClick={onPress}
      >
        <p className="fmt-timeline-kind">Trip</p>
        <p className="text-sm font-medium">
          {formatDistanceMeters(item.distanceM)} ·{" "}
          {formatDurationSeconds(item.endTst - item.startTst)}
        </p>
        <p className="text-xs text-[var(--muted)]">
          {formatTstClock(item.startTst)} → {formatTstClock(item.endTst)}
        </p>
      </button>
    </li>
  );
}