export {
  analyzeTrack as analyzeTrackBase,
  attachHotspotsToStops,
  buildThirtyDayHotspots,
  clusterStopsIntoHotspots,
  computeBubbleRadius,
  computeHeatIntensity,
  deviceKeyFromLocations,
  type HotspotPresentation,
  type StopWithHotspot,
} from "./hotspots";
export {
  filterLocations,
  rejectImplausibleSpeedJumps,
  rejectOutAndBackSpikes,
  dropInvalidAndLowAccuracy,
} from "./filter";
export {
  segmentFilteredPoints,
  segmentLocations,
  tripDurationS,
  tripPolylineCoordinates,
  type SegmentOptions,
  type SegmentResult,
} from "./segment";
export {
  collectTripPoints,
  enrichTripsWithTransport,
  formatTripDistance,
  formatTripSpeedMph,
  inferTransportMode,
  type InferTransportModeOptions,
} from "./transportMode";
export {
  BUBBLE_RADIUS_BASE,
  BUBBLE_RADIUS_MAX,
  HEAT_MAX,
  HEAT_MIN,
  HOTSPOT_RADIUS_M,
  MAX_ACCURACY_M,
  SIGNAL_GAP_S,
  SPIKE_OUT_MIN_M,
  SPIKE_RETURN_MAX_M,
  SPIKE_WINDOW_S,
  STOP_MIN_DURATION_S,
  STOP_RADIUS_M,
  TELEPORT_CONFIRM_M,
  TELEPORT_JUMP_M,
  TELEPORT_SPEED_KMH,
  TRAVEL_DEBOUNCE_POINTS,
  TRIP_SIMPLIFY_TOLERANCE_M,
} from "./constants";
export {
  buildTransitPackIndex,
  isInsideTransitPack,
  fetchNycTransitPack,
  loadBundledTransitPack,
  nearestCitibikeDocks,
  nearestCommuterStations,
  nearestSubwayComplexes,
  parseTransitPackJson,
  type NycTransitPackJson,
  type TransitPackIndex,
} from "./transitPack";
export { matchSubwayTrip, type SubwayMatchInput } from "./subwayMatcher";
export {
  classifyTripGeo,
  enrichTripsWithGeoTransport,
  type TripGeoInput,
} from "./geoClassifier";

import type { RecorderLocation, TrackAnalysis } from "@/types/contracts";
import { enrichTripsWithGeoTransport } from "./geoClassifier";
import { analyzeTrack as analyzeTrackBase } from "./hotspots";
import type { SegmentOptions } from "./segment";
import type { TransitPackIndex } from "./transitPack";
import { collectTripPoints } from "./transportMode";
import { guardSparseBikeLocal } from "./sparseBikeGuard";

export interface AnalyzeTrackOptions extends SegmentOptions {
  transitPack?: TransitPackIndex;
}

export function analyzeTrack(
  activeLocations: RecorderLocation[],
  thirtyDayLocations?: RecorderLocation[],
  options?: AnalyzeTrackOptions,
): TrackAnalysis {
  const { transitPack, ...segmentOptions } = options ?? {};
  const analysis = analyzeTrackBase(
    activeLocations,
    thirtyDayLocations,
    segmentOptions,
  );
  const filtered = [...activeLocations].sort((a, b) => a.tst - b.tst);
  if (!transitPack) {
    return {
      ...analysis,
      trips: analysis.trips.map((trip) =>
        guardSparseBikeLocal(
          trip,
          collectTripPoints(trip, filtered),
          analysis.gaps.filter(
            (g) => g.startTst >= trip.startTst && g.endTst <= trip.endTst,
          ),
          null,
        ),
      ),
    };
  }
  return {
    ...analysis,
    trips: enrichTripsWithGeoTransport(
      analysis.trips,
      filtered,
      analysis.gaps,
      transitPack,
    ),
  };
}