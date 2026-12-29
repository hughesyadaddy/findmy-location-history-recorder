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
} from "@/lib/track/transportMode";
import type { StopPlaceResult, StopSegment, TransportMode, TripSegment } from "@/types/contracts";
import { SubwayLinePillRow } from "./SubwayLinePill";
import { TripSelectionContext } from "./SelectionContext";
import { formatPillDate } from "@/lib/map/labels";
import {
  TRAVEL_MODE_ACCENT,
  adjacentStopsForTrip,
  formatGeoEvidenceCue,
  formatSubwayStationRouteCaption,
  formatTransferStationCaption,
  formatTravelRouteLabel,
  isCitibikeTrip,
  resolveStopDisplayName,
  tripDurationSeconds,
} from "./travelBubbleUtils";

export type TravelBubbleProps = {
  trip: TripSegment;
  stops: readonly StopSegment[];
  stopPlaces: Readonly<Record<string, StopPlaceResult>>;
  selected: boolean;
  /** Color-code as the selected stop's arrival (green) or departure (pink) leg. */
  legRole?: "incoming" | "outgoing" | null;
  onSelect: (id: string | null) => void;
  /** Re-frame map when the trip is already selected. */
  onTripFocus?: (id: string) => void;
  articleRef?: (el: HTMLElement | null) => void;
  showGpsPings?: boolean;
  onToggleGpsPings?: () => void;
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
  const subwayLeg = trip.transport?.transit?.legs?.[0];
  const accent =
    mode === "subway" && subwayLeg?.colorHex
      ? subwayLeg.colorHex
      : TRAVEL_MODE_ACCENT[mode];
  return {
    Icon: MODE_ICON[mode],
    title: trip.transport?.label ?? MODE_FALLBACK_TITLE[mode],
    accent,
  };
}

export function TravelBubble({
  trip,
  stops,
  stopPlaces,
  selected,
  legRole = null,
  onSelect,
  onTripFocus,
  articleRef,
  showGpsPings = false,
  onToggleGpsPings,
}: TravelBubbleProps) {
  const visual = getTravelModeVisual(trip);
  const { Icon, title, accent } = visual;
  const mode = trip.transport?.mode ?? "transit";
  const transport = trip.transport;
  const transit = transport?.transit;
  const subwayLegs = transit?.legs ?? [];
  const durationS = tripDurationSeconds(trip);
  const { prev, next } = adjacentStopsForTrip(trip, stops);
  const prevName = prev ? resolveStopDisplayName(prev, stopPlaces) : null;
  const nextName = next ? resolveStopDisplayName(next, stopPlaces) : null;
  const routeLabel = formatTravelRouteLabel(prevName, nextName);
  const evidenceCue = transport ? formatGeoEvidenceCue(transport) : null;
  const citibike = isCitibikeTrip(transport);
  const transferCaption = transit ? formatTransferStationCaption(transit) : null;
  const subwayStationsCaption = subwayLegs.length
    ? formatSubwayStationRouteCaption(subwayLegs)
    : null;

  const legAccent =
    legRole === "incoming"
      ? "#22C55E"
      : legRole === "outgoing"
        ? "#EC4899"
        : null;
  const activeAccent = legAccent ?? accent;
  const borderMix = `color-mix(in srgb, ${activeAccent} ${selected ? 55 : legAccent ? 50 : 38}%, transparent)`;
  const bgMix = `color-mix(in srgb, ${activeAccent} ${selected ? 14 : legAccent ? 12 : 9}%, transparent)`;
  const badgeBg = `color-mix(in srgb, ${accent} 22%, transparent)`;

  const handleClick = () => {
    // Clicking the selected trip again clears the selection (back to overview).
    if (selected) {
      onSelect(null);
      return;
    }
    onSelect(trip.id);
    onTripFocus?.(trip.id);
  };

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
        data-leg-role={legRole ?? undefined}
        data-travel-mode={mode}
        className={clsx(
          "ml-2 rounded-2xl border p-3 transition-shadow",
          selected && "c2-selected-ring",
        )}
        style={{
          borderTopColor: borderMix,
          borderRightColor: borderMix,
          borderBottomColor: borderMix,
          borderLeftColor: legAccent ?? borderMix,
          borderLeftWidth: legAccent ? "4px" : undefined,
          backgroundColor: bgMix,
        }}
      >
        <button
          type="button"
          className="fmt-timeline-selectable min-h-[44px] w-full text-left"
          onClick={handleClick}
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
              <div className="min-w-0 flex-1">
                <p className="c2-display truncate text-sm font-semibold text-[var(--c2-paper)]">
                  {title}
                </p>
                {legRole || citibike ? (
                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                    {legRole ? (
                      <span
                        data-testid={`trip-leg-badge-${legRole}`}
                        className="inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                        style={{
                          color: legAccent!,
                          backgroundColor: `color-mix(in srgb, ${legAccent!} 18%, transparent)`,
                          border: `1px solid color-mix(in srgb, ${legAccent!} 40%, transparent)`,
                        }}
                      >
                        {legRole === "incoming" ? "Arrival" : "Departure"}
                      </span>
                    ) : null}
                    {citibike ? (
                      <span
                        className="inline-flex rounded-full bg-[#003087] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white"
                        data-testid="citibike-badge"
                      >
                        Citi Bike
                      </span>
                    ) : null}
                  </div>
                ) : null}

              </div>
            </div>
            <span
              className="shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold tabular-nums text-[var(--c2-paper)]"
              style={{ backgroundColor: badgeBg }}
            >
              <span data-testid="travel-bubble-date">{formatPillDate(trip.startTst, trip.endTst)}</span>
              <span className="text-[var(--c2-muted)]"> · </span>
              {formatDurationSeconds(durationS)}
              <span className="text-[var(--c2-muted)]"> · </span>
              {formatTripDistance(trip.distanceM)}
            </span>
          </div>

          {subwayLegs.length > 0 ? (
            <div className="mt-2 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <SubwayLinePillRow legs={subwayLegs} />
                <span className="text-[9px] font-medium uppercase tracking-wide text-[var(--c2-muted)]">
                  {mode === "train" ? "Estimated rail line" : "Estimated subway line"}
                </span>
              </div>
              {subwayStationsCaption ? (
                <p className="truncate text-[11px] font-medium text-[var(--c2-lead)]">
                  {subwayStationsCaption}
                </p>
              ) : null}
              {transferCaption ? (
                <p className="truncate text-[10px] text-[var(--c2-muted)]">
                  {transferCaption}
                </p>
              ) : null}
            </div>
          ) : null}

          {routeLabel && !subwayStationsCaption ? (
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
            {evidenceCue ? (
              <span className="max-w-[min(100%,14rem)] truncate rounded-full border border-[var(--c2-border)] px-2 py-0.5 font-medium text-[var(--c2-lead)]">
                {evidenceCue}
              </span>
            ) : null}
          </div>
        </button>
        {selected ? (
          <TripSelectionContext
            trip={trip}
            stops={stops}
            stopPlaces={stopPlaces}
            onSelect={onSelect}
            showGpsPings={showGpsPings}
            onToggleGpsPings={onToggleGpsPings}
          />
        ) : null}
      </article>
    </li>
  );
}