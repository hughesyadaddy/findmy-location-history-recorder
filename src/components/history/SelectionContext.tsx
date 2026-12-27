"use client";

import clsx from "clsx";
import { ArrowDownToLine, ArrowUpFromLine, Clock, MapPin, Radio } from "lucide-react";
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
import { SubwayLinePillRow } from "./SubwayLinePill";
import { getTravelModeVisual } from "./TravelBubble";
import { resolveStopDisplayName } from "./travelBubbleUtils";

type Places = Readonly<Record<string, StopPlaceResult>>;

const INCOMING_ACCENT = "#14B8A6";
const OUTGOING_ACCENT = "#F97316";

function clock(tst: number): string {
  return new Date(tst * 1000).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function stopName(stop: StopSegment | null | undefined, places: Places): string {
  return stop ? resolveStopDisplayName(stop, places) : "Unknown place";
}

function stopAddress(stop: StopSegment | null | undefined, places: Places): string | null {
  if (!stop) return null;
  const addr = places[stop.id]?.address?.trim();
  return addr || null;
}

function Row({
  icon,
  badge,
  accentColor,
  children,
  onClick,
  testId,
}: {
  icon: ReactNode;
  badge: string;
  accentColor?: string;
  children: ReactNode;
  onClick?: () => void;
  testId: string;
}) {
  const body = (
    <>
      <span
        className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
        style={
          accentColor
            ? {
                color: accentColor,
                backgroundColor: "color-mix(in srgb, " + accentColor + " 18%, transparent)",
                border: "1px solid color-mix(in srgb, " + accentColor + " 38%, transparent)",
              }
            : {
                color: "var(--c2-lead)",
                backgroundColor: "color-mix(in srgb, var(--c2-harbor) 55%, transparent)",
                border: "1px solid var(--c2-border)",
              }
        }
      >
        {icon}
        <span>{badge}</span>
      </span>
      <span className="min-w-0 flex-1 text-xs leading-snug text-[var(--c2-lead)]">
        {children}
      </span>
    </>
  );
  const cls = "flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left";
  const style = accentColor ? { borderLeft: "3px solid " + accentColor } : undefined;
  if (!onClick) {
    return (
      <div className={cls} style={style} data-testid={testId}>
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
      style={style}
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
  accentColor,
}: {
  trip: TripSegment;
  fromTst: number;
  toTst: number;
  place: string;
  placePrefix: string;
  accentColor: string;
}) {
  const { Icon, title } = getTravelModeVisual(trip);
  const subwayLegs = trip.transport?.transit?.legs ?? [];
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden />
        <span className="font-semibold text-[var(--c2-paper)]">{title}</span>
        {subwayLegs.length > 0 ? <SubwayLinePillRow legs={subwayLegs} /> : null}
        <span className="font-medium text-[var(--c2-paper)]">
          · {formatDurationSeconds(Math.max(0, toTst - fromTst))}
        </span>
        <span>· {formatTripDistance(trip.distanceM)}</span>
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px] text-[var(--c2-muted)]">
        <span className="tabular-nums">{formatClockRange(fromTst, toTst)}</span>
        <span className="min-w-0 truncate">
          · {placePrefix}{" "}
          <span className="font-medium text-[var(--c2-lead)]">{place}</span>
        </span>
      </span>
    </span>
  );
}

function GpsPingsToggle({
  active,
  onToggle,
}: {
  active: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      data-testid="toggle-gps-pings"
      aria-pressed={active}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={clsx(
        "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors",
        active
          ? "border-[var(--c2-sea-glass)] bg-[color-mix(in_srgb,var(--c2-sea-glass)_16%,transparent)] text-[var(--c2-paper)]"
          : "border-[var(--c2-border)] text-[var(--c2-muted)] hover:text-[var(--c2-lead)]",
      )}
    >
      <Radio className="h-3 w-3" aria-hidden />
      <span>{active ? "Hide GPS pings" : "Show GPS pings"}</span>
    </button>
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
  showGpsPings = false,
  onToggleGpsPings,
}: {
  stop: StopSegment;
  stops: readonly StopSegment[];
  trips: readonly TripSegment[];
  gaps: readonly GapSegment[];
  stopPlaces: Places;
  onSelect: (id: string | null) => void;
  showGpsPings?: boolean;
  onToggleGpsPings?: () => void;
}) {
  const incoming = incomingTripForStop(stop, trips, stops, gaps);
  const outgoing = outgoingTripForStop(stop, trips, stops, gaps);
  const from = incoming ? (departureStopForTrip(incoming, [...stops]) ?? null) : null;
  const to = outgoing ? (arrivalStopForTrip(outgoing, [...stops]) ?? null) : null;
  const dwell = Math.max(0, stop.leaveTst - stop.arriveTst);
  const address = stopAddress(stop, stopPlaces);

  return (
    <div
      className="mt-2 space-y-1 rounded-xl border border-[var(--c2-border)] bg-[color-mix(in_srgb,var(--c2-surface)_78%,transparent)] p-1.5"
      data-testid="stop-selection-context"
    >
      {incoming ? (
        <Row
          icon={<ArrowDownToLine className="h-3 w-3" aria-hidden />}
          badge="In"
          accentColor={INCOMING_ACCENT}
          testId="stop-context-arrived"
          onClick={() => onSelect(incoming.id)}
        >
          <TripSummary
            trip={incoming}
            fromTst={incoming.startTst}
            toTst={stop.arriveTst}
            place={stopName(from, stopPlaces)}
            placePrefix="from"
            accentColor={INCOMING_ACCENT}
          />
        </Row>
      ) : null}
      <Row
        icon={<Clock className="h-3 w-3" aria-hidden />}
        badge="Stayed"
        testId="stop-context-stayed"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
            <span className="font-semibold text-[var(--c2-paper)]">
              {stopName(stop, stopPlaces)}
            </span>
            <span className="font-medium text-[var(--c2-paper)]">
              · {formatDurationSeconds(dwell)}
            </span>
            <span className="tabular-nums text-[var(--c2-lead)]">
              · {formatClockRange(stop.arriveTst, stop.leaveTst)}
            </span>
            <span className="text-[var(--c2-muted)]">
              · {formatPillDate(stop.arriveTst, stop.leaveTst)}
            </span>
          </span>
          {address ? (
            <span
              className="flex items-start gap-1 text-[11px] text-[var(--c2-muted)]"
              data-testid="stop-context-address"
            >
              <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-[var(--c2-amber)]" aria-hidden />
              <span className="min-w-0 break-words">{address}</span>
            </span>
          ) : null}
        </span>
      </Row>
      {outgoing ? (
        <Row
          icon={<ArrowUpFromLine className="h-3 w-3" aria-hidden />}
          badge="Out"
          accentColor={OUTGOING_ACCENT}
          testId="stop-context-left"
          onClick={() => onSelect(outgoing.id)}
        >
          <TripSummary
            trip={outgoing}
            // Anchor at the stop's departure so sparse legs read continuously.
            fromTst={Math.min(stop.leaveTst, outgoing.startTst)}
            toTst={outgoing.endTst}
            place={stopName(to, stopPlaces)}
            placePrefix="to"
            accentColor={OUTGOING_ACCENT}
          />
        </Row>
      ) : null}
      {onToggleGpsPings && (incoming || outgoing) ? (
        <div className="flex justify-end pt-0.5">
          <GpsPingsToggle active={showGpsPings} onToggle={onToggleGpsPings} />
        </div>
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
  showGpsPings = false,
  onToggleGpsPings,
}: {
  trip: TripSegment;
  stops: readonly StopSegment[];
  stopPlaces: Places;
  onSelect: (id: string | null) => void;
  showGpsPings?: boolean;
  onToggleGpsPings?: () => void;
}) {
  const dep = departureStopForTrip(trip, [...stops]) ?? null;
  const arr = arrivalStopForTrip(trip, [...stops]) ?? null;
  const depOk = dep != null && dep.leaveTst <= trip.startTst + 60 ? dep : null;
  const arrOk = arr != null && arr.arriveTst >= trip.endTst - 60 ? arr : null;
  if (!depOk && !arrOk && !onToggleGpsPings) return null;
  const depAddr = stopAddress(depOk, stopPlaces);
  const arrAddr = stopAddress(arrOk, stopPlaces);
  return (
    <div
      className="mt-2 space-y-1 rounded-xl border border-[var(--c2-border)] bg-[color-mix(in_srgb,var(--c2-surface)_78%,transparent)] p-1.5"
      data-testid="trip-selection-context"
    >
      {depOk ? (
        <Row
          icon={<ArrowUpFromLine className="h-3 w-3" aria-hidden />}
          badge="From"
          accentColor={INCOMING_ACCENT}
          testId="trip-context-departure"
          onClick={() => onSelect(depOk.id)}
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
              <span className="font-semibold text-[var(--c2-paper)]">
                {stopName(depOk, stopPlaces)}
              </span>
              <span className="tabular-nums">
                · left {clock(Math.min(depOk.leaveTst, trip.startTst))}
              </span>
              <span>· {formatPillDate(depOk.leaveTst)}</span>
            </span>
            {depAddr ? (
              <span className="text-[11px] text-[var(--c2-muted)]">{depAddr}</span>
            ) : null}
          </span>
        </Row>
      ) : null}
      {arrOk ? (
        <Row
          icon={<ArrowDownToLine className="h-3 w-3" aria-hidden />}
          badge="To"
          accentColor={OUTGOING_ACCENT}
          testId="trip-context-arrival"
          onClick={() => onSelect(arrOk.id)}
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
              <span className="font-semibold text-[var(--c2-paper)]">
                {stopName(arrOk, stopPlaces)}
              </span>
              <span className="tabular-nums">· arrived {clock(arrOk.arriveTst)}</span>
              <span>
                · stayed {formatDurationSeconds(Math.max(0, arrOk.leaveTst - arrOk.arriveTst))}
              </span>
            </span>
            {arrAddr ? (
              <span className="text-[11px] text-[var(--c2-muted)]">{arrAddr}</span>
            ) : null}
          </span>
        </Row>
      ) : null}
      {onToggleGpsPings ? (
        <div className="flex justify-end pt-0.5">
          <GpsPingsToggle active={showGpsPings} onToggle={onToggleGpsPings} />
        </div>
      ) : null}
    </div>
  );
}
