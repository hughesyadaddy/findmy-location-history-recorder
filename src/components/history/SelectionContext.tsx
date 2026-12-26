"use client";

import clsx from "clsx";
import { ArrowDownToLine, ArrowUpFromLine, Clock } from "lucide-react";
import type { ReactNode } from "react";
import {
  formatClockRange,
  formatDurationSeconds,
} from "@/components/ui/avatarUtils";
import { formatPillDate } from "@/lib/map/labels";
import { formatTripDistance } from "@/lib/track/transportMode";
import {
  arrivalStopForTrip,
  departureStopForTrip,
} from "@/lib/map/routeGeometry";
import {
  incomingTripForStop,
  outgoingTripForStop,
} from "@/lib/track/selectionFocus";
import type {
  GapSegment,
  StopPlaceResult,
  StopSegment,
  TripSegment,
} from "@/types/contracts";
import { getTravelModeVisual } from "./TravelBubble";
import { resolveStopDisplayName } from "./travelBubbleUtils";

type Places = Readonly<Record<string, StopPlaceResult>>;

function clock(tst: number): string {
  return new Date(tst * 1000).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function stopName(stop: StopSegment | null | undefined, places: Places): string {
  return stop ? resolveStopDisplayName(stop, places) : "Unknown place";
}

function Row({
  icon,
  label,
  children,
  onClick,
  testId,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  onClick?: () => void;
  testId: string;
}) {
  const body = (
    <>
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-[var(--c2-muted)]">
        {icon}
      </span>
      <span className="w-14 shrink-0 text-[10px] font-bold uppercase tracking-wide text-[var(--c2-muted)]">
        {label}
      </span>
      <span className="min-w-0 flex-1 text-xs text-[var(--c2-lead)]">{children}</span>
    </>
  );
  const cls = "flex w-full items-start gap-2 rounded-lg px-1.5 py-1 text-left";
  if (!onClick) {
    return (
      <div className={cls} data-testid={testId}>
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={clsx(
        cls,
        "transition-colors hover:bg-[color-mix(in_srgb,var(--c2-harbor)_45%,transparent)]",
      )}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {body}
    </button>
  );
}

function TripSummary({
  trip,
  fromTst,
  toTst,
  place,
  placePrefix,
}: {
  trip: TripSegment;
  fromTst: number;
  toTst: number;
  place: string;
  placePrefix: string;
}) {
  const { Icon, title, accent } = getTravelModeVisual(trip);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} aria-hidden />
      <span className="font-semibold text-[var(--c2-paper)]">{title}</span>
      <span>· {formatDurationSeconds(Math.max(0, toTst - fromTst))}</span>
      <span>· {formatTripDistance(trip.distanceM)}</span>
      <span className="tabular-nums">· {formatClockRange(fromTst, toTst)}</span>
      <span className="min-w-0 truncate">
        · {placePrefix} <span className="font-medium text-[var(--c2-paper)]">{place}</span>
      </span>
    </span>
  );
}

/** Arrived / Stayed / Left summary shown on a selected stop. */
export function StopSelectionContext({
  stop,
  stops,
  trips,
  gaps,
  stopPlaces,
  onSelect,
}: {
  stop: StopSegment;
  stops: readonly StopSegment[];
  trips: readonly TripSegment[];
  gaps: readonly GapSegment[];
  stopPlaces: Places;
  onSelect: (id: string | null) => void;
}) {
  const incoming = incomingTripForStop(stop, trips, stops, gaps);
  const outgoing = outgoingTripForStop(stop, trips, stops, gaps);
  const from = incoming ? (departureStopForTrip(incoming, [...stops]) ?? null) : null;
  const to = outgoing ? (arrivalStopForTrip(outgoing, [...stops]) ?? null) : null;
  const dwell = Math.max(0, stop.leaveTst - stop.arriveTst);
  return (
    <div
      className="mt-2 space-y-0.5 rounded-xl border border-[var(--c2-border)] bg-[color-mix(in_srgb,var(--c2-surface)_70%,transparent)] p-1"
      data-testid="stop-selection-context"
    >
      {incoming ? (
        <Row
          icon={<ArrowDownToLine className="h-3.5 w-3.5" aria-hidden />}
          label="Arrived"
          testId="stop-context-arrived"
          onClick={() => onSelect(incoming.id)}
        >
          <TripSummary
            trip={incoming}
            fromTst={incoming.startTst}
            toTst={stop.arriveTst}
            place={stopName(from, stopPlaces)}
            placePrefix="from"
          />
        </Row>
      ) : null}
      <Row
        icon={<Clock className="h-3.5 w-3.5" aria-hidden />}
        label="Stayed"
        testId="stop-context-stayed"
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
          <span className="font-semibold text-[var(--c2-paper)]">
            {stopName(stop, stopPlaces)}
          </span>
          <span>· {formatDurationSeconds(dwell)}</span>
          <span className="tabular-nums">
            · {formatClockRange(stop.arriveTst, stop.leaveTst)}
          </span>
          <span>· {formatPillDate(stop.arriveTst, stop.leaveTst)}</span>
        </span>
      </Row>
      {outgoing ? (
        <Row
          icon={<ArrowUpFromLine className="h-3.5 w-3.5" aria-hidden />}
          label="Left"
          testId="stop-context-left"
          onClick={() => onSelect(outgoing.id)}
        >
          <TripSummary
            trip={outgoing}
            // Anchor at the stop's departure so sparse legs (e.g. a turnaround
            // whose first moving fix comes ~10 min later) read continuously.
            fromTst={Math.min(stop.leaveTst, outgoing.startTst)}
            toTst={outgoing.endTst}
            place={stopName(to, stopPlaces)}
            placePrefix="to"
          />
        </Row>
      ) : null}
    </div>
  );
}

/** Departure / arrival stops shown on a selected trip. */
export function TripSelectionContext({
  trip,
  stops,
  stopPlaces,
  onSelect,
}: {
  trip: TripSegment;
  stops: readonly StopSegment[];
  stopPlaces: Places;
  onSelect: (id: string | null) => void;
}) {
  const dep = departureStopForTrip(trip, [...stops]) ?? null;
  const arr = arrivalStopForTrip(trip, [...stops]) ?? null;
  const depOk = dep != null && dep.leaveTst <= trip.startTst + 60 ? dep : null;
  const arrOk = arr != null && arr.arriveTst >= trip.endTst - 60 ? arr : null;
  if (!depOk && !arrOk) return null;
  return (
    <div
      className="mt-2 space-y-0.5 rounded-xl border border-[var(--c2-border)] bg-[color-mix(in_srgb,var(--c2-surface)_70%,transparent)] p-1"
      data-testid="trip-selection-context"
    >
      {depOk ? (
        <Row
          icon={<ArrowUpFromLine className="h-3.5 w-3.5" aria-hidden />}
          label="Left"
          testId="trip-context-departure"
          onClick={() => onSelect(depOk.id)}
        >
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
            <span className="font-semibold text-[var(--c2-paper)]">
              {stopName(depOk, stopPlaces)}
            </span>
            <span className="tabular-nums">
              · left {clock(Math.min(depOk.leaveTst, trip.startTst))}
            </span>
            <span>· {formatPillDate(depOk.leaveTst)}</span>
          </span>
        </Row>
      ) : null}
      {arrOk ? (
        <Row
          icon={<ArrowDownToLine className="h-3.5 w-3.5" aria-hidden />}
          label="Arrived"
          testId="trip-context-arrival"
          onClick={() => onSelect(arrOk.id)}
        >
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
            <span className="font-semibold text-[var(--c2-paper)]">
              {stopName(arrOk, stopPlaces)}
            </span>
            <span className="tabular-nums">· arrived {clock(arrOk.arriveTst)}</span>
            <span>
              · stayed {formatDurationSeconds(Math.max(0, arrOk.leaveTst - arrOk.arriveTst))}
            </span>
          </span>
        </Row>
      ) : null}
    </div>
  );
}
