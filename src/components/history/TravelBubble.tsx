"use client";

import clsx from "clsx";
import {
  ArrowRight,
  Bike,
  Bus,
  Car,
  Footprints,
  Plane,
  TrainFront,
  TramFront,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  formatClockRange,
  formatDurationSeconds,
} from "@/components/ui/avatarUtils";
import {
  formatTripDistance,
  formatTripSpeedMph,
} from "@/lib/track/transportMode";
import type { StopPlaceResult, StopSegment, TransportMode, TripSegment } from "@/types/contracts";
import {
  TRAVEL_MODE_ACCENT,
  adjacentStopsForTrip,
  formatTravelRouteLabel,
  resolveStopDisplayName,
  tripDurationSeconds,
} from "./travelBubbleUtils";

export type TravelBubbleProps = {
  trip: TripSegment;
  stops: readonly StopSegment[];
  stopPlaces: Readonly<Record<string, StopPlaceResult>>;
  selected: boolean;
  onSelect: (id: string | null) => void;
  articleRef?: (el: HTMLElement | null) => void;
};

type ModeVisual = {
  Icon: LucideIcon;
  title: string;
  accent: string;
};

const MODE_ICON: Record<TransportMode, LucideIcon> = {
  car: Car,
  subway: TramFront,
  train: TrainFront,
  plane: Plane,
  walk: Footprints,
  bike: Bike,
  transit: Bus,
};

const MODE_FALLBACK_TITLE: Record<TransportMode, string> = {
  car: "Driving",
  subway: "Subway",
  train: "Train",
  plane: "Flight",
  walk: "Walking",
  bike: "Cycling",
  transit: "Transit",
};

export function getTravelModeVisual(trip: TripSegment): ModeVisual {
  const mode: TransportMode = trip.transport?.mode ?? "transit";
  return {
    Icon: MODE_ICON[mode],
    title: trip.transport?.label ?? MODE_FALLBACK_TITLE[mode],
    accent: TRAVEL_MODE_ACCENT[mode],
  };
}

function travelMetadataCaption(trip: TripSegment): string | null {
  const transport = trip.transport;
  if (!transport) return null;
  if (transport.avgSpeedKmh > 0) {
    return `${formatTripSpeedMph(transport.avgSpeedKmh)} avg`;
  }
  const reason = transport.reason?.trim();
  if (!reason) return null;
  if (reason.length <= 42) return reason;
  return `${reason.slice(0, 39)}…`;
}

export function TravelBubble({
  trip,
  stops,
  stopPlaces,
  selected,
  onSelect,
  articleRef,
}: TravelBubbleProps) {
  const visual = getTravelModeVisual(trip);
  const { Icon, title, accent } = visual;
  const mode = trip.transport?.mode ?? "transit";
  const durationS = tripDurationSeconds(trip);
  const { prev, next } = adjacentStopsForTrip(trip, stops);
  const prevName = prev ? resolveStopDisplayName(prev, stopPlaces) : null;
  const nextName = next ? resolveStopDisplayName(next, stopPlaces) : null;
  const routeLabel = formatTravelRouteLabel(prevName, nextName);
  const meta = travelMetadataCaption(trip);

  const borderMix = `color-mix(in srgb, ${accent} ${selected ? 55 : 38}%, transparent)`;
  const bgMix = `color-mix(in srgb, ${accent} ${selected ? 14 : 9}%, transparent)`;
  const badgeBg = `color-mix(in srgb, ${accent} 22%, transparent)`;

  return (
    <li className="relative">
      <div
        className="absolute left-0 top-3 flex h-3 w-3 items-center justify-center rounded-full border-2 bg-[var(--c2-surface)]"
        style={{ borderColor: accent }}
        aria-hidden
      >
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: accent }}
        />
      </div>
      <article
        ref={articleRef}
        data-timeline-key={`trip:${trip.id}`}
        data-timeline-selected={selected ? "true" : undefined}
        data-travel-mode={mode}
        className={clsx(
          "ml-2 rounded-2xl border p-3 transition-shadow",
          selected && "c2-selected-ring",
        )}
        style={{
          borderColor: borderMix,
          backgroundColor: bgMix,
        }}
      >
        <button
          type="button"
          className="fmt-timeline-selectable min-h-[44px] w-full text-left"
          onClick={() => onSelect(selected ? null : trip.id)}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: badgeBg,
                  color: accent,
                }}
              >
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <p className="c2-display min-w-0 truncate text-sm font-semibold text-[var(--c2-paper)]">
                {title}
              </p>
            </div>
            <span
              className="shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold tabular-nums text-[var(--c2-paper)]"
              style={{ backgroundColor: badgeBg }}
            >
              {formatDurationSeconds(durationS)}
              <span className="text-[var(--c2-muted)]"> · </span>
              {formatTripDistance(trip.distanceM)}
            </span>
          </div>

          {routeLabel ? (
            <p className="mt-2 flex min-w-0 items-center gap-1 text-xs text-[var(--c2-lead)]">
              {prevName && nextName ? (
                <>
                  <span className="min-w-0 truncate">{prevName}</span>
                  <ArrowRight
                    className="h-3 w-3 shrink-0 text-[var(--c2-muted)]"
                    aria-hidden
                  />
                  <span className="min-w-0 truncate">{nextName}</span>
                </>
              ) : (
                <span className="min-w-0 truncate">{routeLabel}</span>
              )}
            </p>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[var(--c2-muted)]">
            <span className="text-[var(--c2-lead)]">
              {formatClockRange(trip.startTst, trip.endTst)}
            </span>
            {meta ? (
              <span className="rounded-full border border-[var(--c2-border)] px-2 py-0.5 font-medium text-[var(--c2-lead)]">
                {meta}
              </span>
            ) : null}
          </div>
        </button>
      </article>
    </li>
  );
}