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
import { filterLocationsToRange, historyRangeFromParam } from "@/components/history/dateRanges";
import type { HistorySelection } from "@/lib/history/timelineSelection";
import { selectionKey, toggleSelection } from "@/lib/history/timelineSelection";
import type { HistoryTrackPayload } from "@/components/map/TrackerMap";
import type { HistoryRangeParam } from "@/lib/urlState";
import {
  buildStopPlaceKey,
  resolveStopPlaces,
  type ResolvedStopPlace,
  type StopPlaceInput,
} from "@/lib/api/places";
import { formatStopPlaceDisplay } from "@/lib/history/stopPlaceDisplay";
import type { Stop } from "@/lib/track/segment";
import { PlaceCorrectionPopover } from "@/components/history/PlaceCorrectionPopover";

type Props = {
  people: RecorderLocation[];
  person: RecorderLocation;
  historyRange: HistoryRangeParam;
  onHistoryRangeChange: (h: HistoryRangeParam) => void;
  onPersonChange: (key: string) => void;
  onCloseHistory: () => void;
  onHistoryLoaded: (overlay: HistoryTrackPayload | null) => void;
  onPlayTstChange: (tst: number | null) => void;
  playTst: number | null;
  selection: HistorySelection | null;
  onSelectionChange: (selection: HistorySelection | null) => void;
  scrollToSelectionKey?: string | null;
  /** When false (minimized sheet), defer scrolling selected row into view. */
  panelExpanded?: boolean;
  onStopPlacesChange?: (places: Record<string, ResolvedStopPlace>) => void;
};

export function HistoryPanel({
  people,
  person,
  historyRange,
  onHistoryRangeChange,
  onPersonChange,
  onCloseHistory,
  onHistoryLoaded,
  onPlayTstChange,
  playTst,
  selection,
  onSelectionChange,
  scrollToSelectionKey,
  panelExpanded = true,
  onStopPlacesChange,
}: Props) {
  const loadingRef = useRef(false);
  const placesResolveGenRef = useRef(0);
  const [loading, setLoading] = useState(false);
  const [placesLoading, setPlacesLoading] = useState(false);
  const [stopPlaces, setStopPlaces] = useState<Record<string, ResolvedStopPlace>>(
    {},
  );
  const [points, setPoints] = useState<RecorderLocation[]>([]);
  const playRef = useRef<number | null>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [correctionStopId, setCorrectionStopId] = useState<string | null>(null);

  const range = useMemo(
    () => historyRangeFromParam(historyRange),
    [historyRange],
  );

  const customDay =
    typeof historyRange === "object" && "day" in historyRange
      ? historyRange.day
      : format(new Date(), "yyyy-MM-dd");
  const spanFrom =
    typeof historyRange === "object" && "span" in historyRange
      ? historyRange.span.from
      : customDay;
  const spanTo =
    typeof historyRange === "object" && "span" in historyRange
      ? historyRange.span.to
      : customDay;
  const customMode =
    typeof historyRange === "object" &&
    ("day" in historyRange || "span" in historyRange);

  const load = useCallback(async () => {
    setLoading(true);
    loadingRef.current = true;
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
      loadingRef.current = false;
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

  const stopItems = useMemo(
    () => timeline.filter((i): i is Stop => i.kind === "stop"),
    [timeline],
  );

  const stopInputs = useMemo(
    () =>
      stopItems.map((s) => ({
        lat: s.lat,
        lon: s.lon,
        arriveTst: s.arriveTst,
        leaveTst: s.leaveTst,
      })),
    [stopItems],
  );

  const mergeStopPlaces = useCallback(
    (patch: Record<string, ResolvedStopPlace>) => {
      placesResolveGenRef.current += 1;
      setStopPlaces((prev) => {
        const next = { ...prev, ...patch };
        onStopPlacesChange?.(next);
        return next;
      });
    },
    [onStopPlacesChange],
  );

  useEffect(() => {
    let cancelled = false;
    const gen = ++placesResolveGenRef.current;
    if (!stopItems.length) {
      setStopPlaces({});
      onStopPlacesChange?.({});
      return;
    }
    setPlacesLoading(true);
    void resolveStopPlaces(
      person.username,
      stopItems.map((s) => ({
        lat: s.lat,
        lon: s.lon,
        arriveTst: s.arriveTst,
        leaveTst: s.leaveTst,
      })),
    ).then((resolved) => {
      if (cancelled || gen !== placesResolveGenRef.current) return;
      setStopPlaces((prev) => {
        const next = { ...resolved, ...prev };
        onStopPlacesChange?.(next);
        return next;
      });
      setPlacesLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [stopItems, person.username, onStopPlacesChange]);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackPoints, legs, timeline]);

  useEffect(() => {
    if (!scrollToSelectionKey || !panelExpanded) return;
    const btn = rowRefs.current.get(scrollToSelectionKey);
    btn?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [scrollToSelectionKey, panelExpanded]);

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
          onClick={onCloseHistory}
          className="fmt-icon-btn"
          aria-label="Back to profile"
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
            ["today", "Today", "today"],
            ["yesterday", "Yesterday", "yesterday"],
            ["last7", "Last 7 days", "7d"],
            ["custom", "Custom", "custom"],
          ] as const
        ).map(([id, label, param]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              if (param === "custom") {
                onHistoryRangeChange({ day: customDay });
              } else {
                onHistoryRangeChange(param);
              }
            }}
            className={`fmt-chip ${
              (param === "custom" && customMode) || historyRange === param
                ? "fmt-chip-active"
                : ""
            }`}
          >
            {label}
          </button>
        ))}
        {customMode && (
          <div className="flex w-full flex-wrap gap-2">
            {typeof historyRange === "object" && "day" in historyRange ? (
              <input
                type="date"
                value={customDay}
                onChange={(e) =>
                  onHistoryRangeChange({ day: e.target.value })
                }
                className="fmt-select min-w-0 flex-1"
              />
            ) : (
              <>
                <input
                  type="date"
                  value={spanFrom}
                  onChange={(e) =>
                    onHistoryRangeChange({
                      span: { from: e.target.value, to: spanTo },
                    })
                  }
                  className="fmt-select min-w-0 flex-1"
                  aria-label="Range start"
                />
                <input
                  type="date"
                  value={spanTo}
                  onChange={(e) =>
                    onHistoryRangeChange({
                      span: { from: spanFrom, to: e.target.value },
                    })
                  }
                  className="fmt-select min-w-0 flex-1"
                  aria-label="Range end"
                />
              </>
            )}
          </div>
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
            place={
              item.kind === "stop"
                ? stopPlaces[buildStopPlaceKey(item)]
                : undefined
            }
            placesLoading={item.kind === "stop" && placesLoading}
            selected={
              selection?.id === item.id && selection.kind === item.kind
            }
            personUser={person.username}
            stopInputs={stopInputs}
            correctionOpen={item.kind === "stop" && correctionStopId === item.id}
            onOpenCorrection={() =>
              item.kind === "stop" && setCorrectionStopId(item.id)
            }
            onCloseCorrection={() => setCorrectionStopId(null)}
            onStopPlacesPatch={mergeStopPlaces}
            registerRef={(el) => {
              const mapKey = selectionKey({
                kind: item.kind,
                id: item.id,
              });
              if (el) rowRefs.current.set(mapKey, el);
              else rowRefs.current.delete(mapKey);
            }}
            onPress={() => {
              if (
                item.kind === "signalGap" ||
                item.kind === "stop" ||
                item.kind === "trip"
              ) {
                const next = toggleSelection(selection, {
                  kind: item.kind,
                  id: item.id,
                });
                onSelectionChange(next);
              }
            }}
          />
        ))}
      </ol>
    </div>
  );
}

function StopPlaceLines({
  placeLabel,
  place,
  loading,
  isOverride,
}: {
  placeLabel: string;
  place: ResolvedStopPlace | undefined;
  loading: boolean;
  isOverride?: boolean;
}) {
  const display = formatStopPlaceDisplay(placeLabel, place, loading);
  const resolved = place !== undefined;
  const primary = resolved
    ? display.title
    : loading
      ? `${placeLabel} · …`
      : placeLabel;
  const mutedOnly = !resolved;

  return (
    <div className="mt-1 min-h-[2.25rem] space-y-0.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`text-xs leading-snug ${resolved ? "font-medium text-[var(--foreground)]" : "text-[var(--muted)]"}`}
        >
          {isOverride ? (
            <span className="mr-1 inline text-[var(--accent)]" aria-hidden>
              ✓
            </span>
          ) : null}
          {primary}
        </span>
        {resolved && display.categoryLabel ? (
          <span className="fmt-category-pill">{display.categoryLabel}</span>
        ) : null}
      </div>
      {resolved && display.addressLine ? (
        <p className="text-xs leading-snug text-[var(--muted)]">
          {display.addressLine}
        </p>
      ) : mutedOnly && !loading ? null : null}
    </div>
  );
}

function TimelineRow({
  item,
  place,
  placesLoading,
  selected,
  onPress,
  registerRef,
  personUser = "",
  stopInputs = [],
  correctionOpen = false,
  onOpenCorrection = () => {},
  onCloseCorrection = () => {},
  onStopPlacesPatch = () => {},
}: {
  item: TimelineItem;
  place?: ResolvedStopPlace;
  placesLoading?: boolean;
  selected: boolean;
  onPress: () => void;
  registerRef: (el: HTMLElement | null) => void;
  personUser?: string;
  stopInputs?: StopPlaceInput[];
  correctionOpen?: boolean;
  onOpenCorrection?: () => void;
  onCloseCorrection?: () => void;
  onStopPlacesPatch?: (patch: Record<string, ResolvedStopPlace>) => void;
}) {
  const rowKey = `${item.kind}:${item.id}`;

  if (item.kind === "stop") {
    return (
      <li>
        <div
          ref={registerRef}
          data-timeline-key={rowKey}
          data-timeline-selected={selected ? "true" : "false"}
          className={`fmt-timeline-card ${selected ? "fmt-timeline-selected" : ""}`}
        >
          <div className="flex items-start gap-2">
            <div
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              className="fmt-timeline-selectable min-w-0 flex-1 text-left"
              onClick={onPress}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onPress();
                }
              }}
            >
              <p className="text-sm font-medium leading-snug">
                Stop · {formatTstClock(item.arriveTst)} –{" "}
                {formatTstClock(item.leaveTst)} ·{" "}
                {formatDurationSeconds(item.leaveTst - item.arriveTst)}
              </p>
              <StopPlaceLines
                placeLabel={item.placeLabel}
                place={place}
                loading={Boolean(placesLoading && !place)}
                isOverride={place?.source === "override"}
              />
            </div>
            <button
              type="button"
              className="fmt-secondary-btn shrink-0 px-2 py-1 text-[11px]"
              aria-label="Correct place"
              onClick={() => onOpenCorrection()}
            >
              Fix
            </button>
          </div>
          {correctionOpen ? (
            <PlaceCorrectionPopover
              user={personUser}
              stop={item}
              place={place}
              allStops={stopInputs}
              onUpdated={onStopPlacesPatch}
              onClose={onCloseCorrection}
            />
          ) : null}
        </div>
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
          data-timeline-selected={selected ? "true" : "false"}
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
        data-timeline-selected={selected ? "true" : "false"}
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