import type {
  GapSegment,
  StopSegment,
  TrackAnalysis,
  TripSegment,
} from "@/types/contracts";
import {
  arrivalStopForTrip,
  departureStopForTrip,
} from "@/lib/map/routeGeometry";

/**
 * What the map and timeline should emphasise for the current selection.
 *
 * - Stop selected: the stop plus the trip that arrived there (how they got
 *   there) and the trip that left it (how they got away), with the far-end
 *   stops of those trips as context.
 * - Trip selected: the trip plus its departure and arrival stops.
 * - Gap selected or nothing selected: no focus set (existing behaviour).
 */
export type SelectionFocus = {
  kind: "stop" | "trip";
  selectedId: string;
  /** Trips drawn highlighted (selected trip, or the legs either side of a stop). */
  tripIds: ReadonlySet<string>;
  /** Stops drawn highlighted (selected stop, or the endpoints of a trip). */
  stopIds: ReadonlySet<string>;
  incomingTrip: TripSegment | null;
  outgoingTrip: TripSegment | null;
  departureStop: StopSegment | null;
  arrivalStop: StopSegment | null;
};

/** A neighbour link further apart in time than this is not "the trip either side". */
const NEIGHBOUR_MAX_GAP_S = 3 * 60 * 60;

function gapBetween(
  gaps: readonly GapSegment[],
  fromTst: number,
  toTst: number,
): boolean {
  const lo = Math.min(fromTst, toTst);
  const hi = Math.max(fromTst, toTst);
  return gaps.some((g) => g.startTst >= lo - 1 && g.endTst <= hi + 1 && g.endTst > g.startTst);
}

/** Trip that brought the person to this stop (ends at or just before arrival). */
export function incomingTripForStop(
  stop: StopSegment,
  trips: readonly TripSegment[],
  stops: readonly StopSegment[],
  gaps: readonly GapSegment[] = [],
): TripSegment | null {
  let best: TripSegment | null = null;
  for (const trip of trips) {
    if (trip.endTst > stop.leaveTst + 60) continue;
    if (trip.startTst >= stop.leaveTst) continue;
    const arrivesHere =
      trip.destStopId === stop.id ||
      arrivalStopForTrip(trip, [...stops])?.id === stop.id;
    if (!arrivesHere) continue;
    if (stop.arriveTst - trip.endTst > NEIGHBOUR_MAX_GAP_S) continue;
    if (gapBetween(gaps, trip.endTst, stop.arriveTst)) continue;
    if (!best || trip.endTst > best.endTst) best = trip;
  }
  return best;
}

/** Trip that took the person away from this stop (starts at or just after leaving). */
export function outgoingTripForStop(
  stop: StopSegment,
  trips: readonly TripSegment[],
  stops: readonly StopSegment[],
  gaps: readonly GapSegment[] = [],
): TripSegment | null {
  let best: TripSegment | null = null;
  for (const trip of trips) {
    if (trip.startTst < stop.arriveTst) continue;
    if (trip.endTst <= stop.arriveTst) continue;
    const leavesHere =
      trip.originStopId === stop.id ||
      departureStopForTrip(trip, [...stops])?.id === stop.id;
    if (!leavesHere) continue;
    if (trip.startTst - stop.leaveTst > NEIGHBOUR_MAX_GAP_S) continue;
    if (gapBetween(gaps, stop.leaveTst, trip.startTst)) continue;
    if (!best || trip.startTst < best.startTst) best = trip;
  }
  return best;
}

export function selectionFocus(
  analysis: Pick<TrackAnalysis, "stops" | "trips" | "gaps">,
  selectedId: string | null,
): SelectionFocus | null {
  if (!selectedId) return null;
  const { stops, trips, gaps } = analysis;

  const stop = stops.find((s) => s.id === selectedId);
  if (stop) {
    const incomingTrip = incomingTripForStop(stop, trips, stops, gaps);
    const outgoingTrip = outgoingTripForStop(stop, trips, stops, gaps);
    const tripIds = new Set<string>();
    const stopIds = new Set<string>([stop.id]);
    if (incomingTrip) {
      tripIds.add(incomingTrip.id);
      const from = departureStopForTrip(incomingTrip, stops);
      if (from) stopIds.add(from.id);
    }
    if (outgoingTrip) {
      tripIds.add(outgoingTrip.id);
      const to = arrivalStopForTrip(outgoingTrip, stops);
      if (to) stopIds.add(to.id);
    }
    return {
      kind: "stop",
      selectedId,
      tripIds,
      stopIds,
      incomingTrip,
      outgoingTrip,
      departureStop: null,
      arrivalStop: null,
    };
  }

  const trip = trips.find((t) => t.id === selectedId);
  if (trip) {
    const departureStop = departureStopForTrip(trip, stops) ?? null;
    const arrivalStop = arrivalStopForTrip(trip, stops) ?? null;
    const stopIds = new Set<string>();
    // Only count an endpoint stop that is actually next to the trip in time.
    if (
      departureStop &&
      departureStop.leaveTst <= trip.startTst + 60 &&
      trip.startTst - departureStop.leaveTst <= NEIGHBOUR_MAX_GAP_S &&
      !gapBetween(gaps, departureStop.leaveTst, trip.startTst)
    ) {
      stopIds.add(departureStop.id);
    }
    if (
      arrivalStop &&
      arrivalStop.arriveTst >= trip.endTst - 60 &&
      arrivalStop.arriveTst - trip.endTst <= NEIGHBOUR_MAX_GAP_S &&
      !gapBetween(gaps, trip.endTst, arrivalStop.arriveTst)
    ) {
      stopIds.add(arrivalStop.id);
    }
    return {
      kind: "trip",
      selectedId,
      tripIds: new Set([trip.id]),
      stopIds,
      incomingTrip: null,
      outgoingTrip: null,
      departureStop: stopIds.has(departureStop?.id ?? "") ? departureStop : null,
      arrivalStop: stopIds.has(arrivalStop?.id ?? "") ? arrivalStop : null,
    };
  }

  return null;
}
