"use client";

import clsx from "clsx";
import { MapPin, Radio, WifiOff } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { CategoryPill } from "@/components/ui/CategoryPill";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  formatClockRange,
  formatDurationSeconds,
} from "@/components/ui/avatarUtils";
import type {
  GapSegment,
  HistoryTimelineProps,
  StopSegment,
  TripSegment,
} from "@/types/contracts";
import { InlinePlaceName } from "@/components/history/InlinePlaceName";
import { hotspotForStop } from "./geoMatch";
import { TravelBubble } from "./TravelBubble";
import { formatPillDate } from "@/lib/map/labels";
import { selectionFocus } from "@/lib/track/selectionFocus";

type TimelineRow =
  | { kind: "stop"; stop: StopSegment }
  | { kind: "trip"; trip: TripSegment }
  | { kind: "gap"; gap: GapSegment };

export type HistoryTimelineExtras = HistoryTimelineProps & {
  onFixStop?: (stop: StopSegment) => void;
  onRenameStop?: (stop: StopSegment, name: string) => void | Promise<void>;
  onTripFocus?: (tripId: string) => void;
  showGpsPings?: boolean;
  onToggleGpsPings?: () => void;
};

function formatSince(tst: number): string {
  return new Date(tst * 1000).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function HistoryTimeline({
  analysis,
  stopPlaces,
  selectedId,
  onSelect,
  onFixStop,
  onRenameStop,
  onTripFocus,
  loading = false,
  placesLoading = false,
  showGpsPings = false,
  onToggleGpsPings,
}: HistoryTimelineExtras) {
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  const rows = useMemo(() => {
    const items: { tst: number; row: TimelineRow }[] = [];
    for (const stop of analysis.stops) {
      items.push({ tst: stop.arriveTst, row: { kind: "stop", stop } });
    }
    for (const trip of analysis.trips) {
      items.push({ tst: trip.startTst, row: { kind: "trip", trip } });
    }
    for (const gap of analysis.gaps) {
      items.push({ tst: gap.startTst, row: { kind: "gap", gap } });
    }
    items.sort((a, b) => a.tst - b.tst);
    return items.map((i) => i.row);
  }, [analysis.gaps, analysis.stops, analysis.trips]);

  const focus = useMemo(
    () => selectionFocus(analysis, selectedId),
    [analysis, selectedId],
  );

  useEffect(() => {
    if (!selectedId) return;
    const el = rowRefs.current.get(selectedId);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [selectedId]);

  if (
    !loading &&
    analysis.stops.length === 0 &&
    analysis.trips.length === 0 &&
    analysis.gaps.length === 0
  ) {
    return (
      <p className="px-4 py-6 text-center text-sm text-[var(--c2-muted)]">
        No stops in this range
      </p>
    );
  }

  return (
    <ol
      className={clsx(
        "c2-timeline list-none space-y-3 px-3 py-2 transition-opacity",
        loading && "opacity-60",
      )}
      aria-busy={loading || placesLoading}
    >
      {placesLoading && rows.length === 0
        ? Array.from({ length: 4 }).map((_, i) => (
            <li key={i} className="relative pl-4">
              <Skeleton className="h-16 w-full" />
            </li>
          ))
        : null}
      {rows.map((row) => {
        if (row.kind === "trip") {
          const { trip } = row;
          const selected = selectedId === trip.id;
          const legRole =
            focus?.kind === "stop"
              ? focus.incomingTrip?.id === trip.id
                ? "incoming"
                : focus.outgoingTrip?.id === trip.id
                  ? "outgoing"
                  : null
              : null;
          return (
            <TravelBubble
              key={trip.id}
              trip={trip}
              stops={analysis.stops}
              stopPlaces={stopPlaces}
              selected={selected}
              legRole={legRole}
              onSelect={onSelect}
              onTripFocus={onTripFocus}
              showGpsPings={showGpsPings}
              onToggleGpsPings={onToggleGpsPings}
              articleRef={(el) => {
                if (el) rowRefs.current.set(trip.id, el);
                else rowRefs.current.delete(trip.id);
              }}
            />
          );
        }

        if (row.kind === "gap") {
          const { gap } = row;
          const selected = selectedId === gap.id;
          const label = gap.ongoing
            ? "Location unavailable"
            : "Location off / unavailable";
          return (
            <li key={gap.id} className="relative">
              <div
                className="absolute left-0 top-2 flex h-3 w-3 items-center justify-center rounded-full border border-[var(--c2-amber)] bg-[color-mix(in_srgb,var(--c2-amber)_25%,transparent)]"
                aria-hidden
              >
                <span className="h-1 w-1 rounded-full bg-[var(--c2-amber)]" />
              </div>
              <article
                ref={(el) => {
                  if (el) rowRefs.current.set(gap.id, el);
                  else rowRefs.current.delete(gap.id);
                }}
                data-timeline-key={`gap:${gap.id}`}
                data-timeline-selected={selected ? "true" : undefined}
                className={clsx(
                  "ml-2 rounded-2xl border p-3 transition-shadow",
                  selected
                    ? "c2-selected-ring border-[color-mix(in_srgb,var(--c2-amber)_45%,transparent)] bg-[color-mix(in_srgb,var(--c2-amber)_8%,transparent)]"
                    : "border-[color-mix(in_srgb,var(--c2-amber)_35%,transparent)] bg-[color-mix(in_srgb,var(--c2-amber)_6%,transparent)]",
                )}
              >
                <button
                  type="button"
                  className="fmt-timeline-selectable w-full text-left"
                  onClick={() => onSelect(selected ? null : gap.id)}
                >
                  <div className="flex items-start gap-2">
                    <WifiOff
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--c2-amber)]"
                      aria-hidden
                    />
                    <div className="min-w-0 flex-1">
                      <p className="c2-display text-sm text-[var(--c2-paper)]">
                        {label}
                      </p>
                      {gap.ongoing ? (
                        <p className="mt-1 text-xs text-[var(--c2-lead)]">
                          Location unavailable since {formatSince(gap.startTst)} (
                          {formatDurationSeconds(gap.durationS)} unaccounted)
                        </p>
                      ) : (
                        <>
                          <p className="mt-1 text-xs text-[var(--c2-lead)]">
                            {formatClockRange(gap.startTst, gap.endTst)}
                          </p>
                          <p className="mt-0.5 text-xs font-medium text-[var(--c2-amber)]">
                            {formatDurationSeconds(gap.durationS)} unaccounted
                          </p>
                          {gap.movedM <= 50 ? (
                            <p className="mt-1 text-[10px] text-[var(--c2-muted)]">
                              Reappeared at same spot
                            </p>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>
                </button>
              </article>
            </li>
          );
        }

        const { stop } = row;
        const place = stopPlaces[stop.id];
        const selected = selectedId === stop.id;
        const hotspot = hotspotForStop(stop.lat, stop.lon, analysis.hotspots);
        const dwell = Math.max(0, stop.leaveTst - stop.arriveTst);
        const resolvedName = place?.name?.trim() || stop.placeLabel?.trim();
        const title =
          resolvedName || (placesLoading ? "Locating…" : "Unknown place");
        const isUnknown = !resolvedName && !placesLoading;

        return (
          <li key={stop.id} className="relative">
            <div className="c2-timeline-dot" aria-hidden />
            <article
              ref={(el) => {
                if (el) rowRefs.current.set(stop.id, el);
                else rowRefs.current.delete(stop.id);
              }}
              data-timeline-key={`stop:${stop.id}`}
              data-timeline-selected={selected ? "true" : undefined}
              className={clsx(
                "ml-2 rounded-2xl border p-3 transition-shadow",
                selected
                  ? "c2-selected-ring border-[color-mix(in_srgb,var(--c2-amber)_45%,transparent)] bg-[color-mix(in_srgb,var(--c2-amber)_8%,transparent)]"
                  : "border-[var(--c2-border)] bg-[color-mix(in_srgb,var(--c2-midwater)_35%,transparent)] hover:bg-[color-mix(in_srgb,var(--c2-harbor)_35%,transparent)]",
              )}
            >
              <button
                type="button"
                className="fmt-timeline-selectable w-full text-left"
                onClick={() => onSelect(selected ? null : stop.id)}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {onRenameStop ? (
                      <InlinePlaceName
                        title={title}
                        isUnknown={isUnknown}
                        disabled={placesLoading || title === "Locating…"}
                        onSave={(name) => onRenameStop(stop, name)}
                      />
                    ) : (
                      <p className="c2-display text-sm text-[var(--c2-paper)]">
                        {title}
                      </p>
                    )}
                    {place ? (
                      <div className="mt-1">
                        <CategoryPill
                          category={place.category}
                          label={place.categoryLabel}
                        />
                      </div>
                    ) : null}
                    {place?.address ? (
                      <p
                        className="mt-1 flex items-start gap-1 text-xs text-[var(--c2-muted)]"
                        data-testid="stop-tile-address"
                      >
                        <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-[var(--c2-muted)]" aria-hidden />
                        <span className={clsx("min-w-0", !selected && "truncate")}>
                          {place.address}
                        </span>
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-[var(--c2-lead)]">
                      {formatClockRange(stop.arriveTst, stop.leaveTst)}
                      <span className="text-[var(--c2-muted)]">
                        {" "}
                        · {formatDurationSeconds(dwell)} ·{" "}
                        {formatPillDate(stop.arriveTst, stop.leaveTst)}
                      </span>
                    </p>
                  </div>
                  {hotspot ? (
                    <span className="shrink-0 rounded-full border border-[var(--c2-border)] px-2 py-0.5 text-[10px] font-bold text-[var(--c2-sea-glass)]">
                      {hotspot.visitCount}d / 30d
                    </span>
                  ) : null}
                </div>
              </button>
              {selected && onToggleGpsPings ? (
                <div className="mt-2 flex items-center gap-2 border-t border-[var(--c2-border)] pt-2">
                  <button
                    type="button"
                    data-testid="toggle-gps-pings"
                    aria-pressed={showGpsPings}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c2-border)] px-2 py-1 text-[11px] font-medium text-[var(--c2-muted)] transition-colors hover:text-[var(--c2-paper)]"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleGpsPings();
                    }}
                  >
                    <Radio className="h-3 w-3" aria-hidden />
                    <span>{showGpsPings ? "Hide GPS pings" : "Show GPS pings"}</span>
                  </button>
                </div>
              ) : null}
              {onFixStop ? (
                <button
                  type="button"
                  className="mt-2 rounded-lg border border-[var(--c2-border)] px-2 py-1 text-xs font-semibold text-[var(--c2-lead)]"
                  aria-label="Correct place"
                  onClick={(e) => {
                    e.stopPropagation();
                    onFixStop(stop);
                  }}
                >
                  Fix
                </button>
              ) : null}
            </article>
          </li>
        );
      })}
    </ol>
  );
}