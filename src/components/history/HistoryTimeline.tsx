"use client";

import clsx from "clsx";
import { useEffect, useMemo, useRef } from "react";
import { CategoryPill } from "@/components/ui/CategoryPill";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  formatClockRange,
  formatDurationSeconds,
} from "@/components/ui/avatarUtils";
import type {
  HistoryTimelineProps,
  StopSegment,
  TripSegment,
} from "@/types/contracts";
import { hotspotForStop } from "./geoMatch";

type TimelineRow =
  | { kind: "stop"; stop: StopSegment }
  | { kind: "trip"; trip: TripSegment };

export type HistoryTimelineExtras = HistoryTimelineProps & {
  onFixStop?: (stop: StopSegment) => void;
};

export function HistoryTimeline({
  analysis,
  stopPlaces,
  selectedId,
  onSelect,
  onFixStop,
  loading = false,
  placesLoading = false,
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
    items.sort((a, b) => a.tst - b.tst);
    return items.map((i) => i.row);
  }, [analysis.stops, analysis.trips]);

  useEffect(() => {
    if (!selectedId) return;
    const el = rowRefs.current.get(selectedId);
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [selectedId]);

  if (!loading && analysis.stops.length === 0 && analysis.trips.length === 0) {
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
          return (
            <li key={trip.id} className="relative pl-4">
              <div
                className="absolute left-0 top-0 bottom-0 w-px bg-[var(--c2-sky)] opacity-60"
                aria-hidden
              />
              <p className="text-xs font-medium text-[var(--c2-sky)]">
                Travel · {Math.round(trip.distanceM)} m
              </p>
            </li>
          );
        }

        const { stop } = row;
        const place = stopPlaces[stop.id];
        const selected = selectedId === stop.id;
        const hotspot = hotspotForStop(stop.lat, stop.lon, analysis.hotspots);
        const dwell = Math.max(0, stop.leaveTst - stop.arriveTst);
        const title =
          place?.name?.trim() ||
          stop.placeLabel?.trim() ||
          (placesLoading ? "Locating…" : "Unknown place");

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
                    <p className="c2-display text-sm text-[var(--c2-paper)]">{title}</p>
                    {place ? (
                      <div className="mt-1">
                        <CategoryPill
                          category={place.category}
                          label={place.categoryLabel}
                        />
                      </div>
                    ) : null}
                    {place?.address ? (
                      <p className="mt-1 text-xs text-[var(--c2-muted)]">{place.address}</p>
                    ) : null}
                    <p className="mt-1 text-xs text-[var(--c2-lead)]">
                      {formatClockRange(stop.arriveTst, stop.leaveTst)}
                      <span className="text-[var(--c2-muted)]">
                        {" "}
                        · {formatDurationSeconds(dwell)}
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