/**
 * Frozen shared TypeScript contracts for the nautical rebuild (Wave 1 shards).
 * Do not change field names without coordinating all shards.
 *
 * @module contracts
 */

import type { ReactNode, RefObject } from "react";

/* -------------------------------------------------------------------------- */
/* OwnTracks Recorder (backend)                                               */
/* -------------------------------------------------------------------------- */

/**
 * OwnTracks location payload from Recorder.
 *
 * @see `GET /api/0/list` — list device keys (`username/device`).
 * @see `GET /api/0/last` — latest fix per device.
 * @see `GET /api/0/locations?user={user}&device={device}&from={unix}&to={unix}` — history.
 * @see WebSocket `GET /ws/last` — live location stream (JSON lines, same shape).
 */
export interface RecorderLocation {
  tst: number;
  lon: number;
  lat: number;
  username: string;
  device: string;
  topic: string;
  acc?: number;
  alt?: number;
  batt?: number;
  cog?: number;
  vel?: number;
  vac?: number;
  tid?: string;
  ghash?: string;
  isotst?: string;
  disptst?: string;
  addr?: string;
  locality?: string;
  cc?: string;
  /** Display name from owntracks/.../info retained message */
  name?: string;
  /** Base64 JPEG face from info topic */
  face?: string;
  _type?: string;
}

/** Aggregated row for people list / search directory. */
export interface PersonSummary {
  /** Stable key: `${username}/${device}` */
  key: string;
  username: string;
  device: string;
  displayName: string;
  last: RecorderLocation | null;
  face?: string | null;
}

/* -------------------------------------------------------------------------- */
/* Track segmentation & hotspots (shard-2)                                    */
/* -------------------------------------------------------------------------- */

export interface StopSegment {
  kind: "stop";
  id: string;
  arriveTst: number;
  leaveTst: number;
  lat: number;
  lon: number;
  placeLabel?: string;
  pointCount?: number;
}

export type TransportMode =
  | "walk"
  | "bike"
  | "car"
  | "subway"
  | "train"
  | "plane"
  | "transit";

export interface SubwayLeg {
  lines: string[];
  fromStation: string;
  toStation: string;
  colorHex: string;
  textColorHex: string;
}

export interface TransitDetails {
  system:
    | "nyc-subway"
    | "lirr"
    | "metro-north"
    | "osm-rail"
    | "nyc-bus"
    | "citibike";
  legs: SubwayLeg[];
  transfers: string[];
  signals: string[];
}

/** Inferred mode for a trip from Find My GPS sampling patterns. */
export interface TransportInference {
  mode: TransportMode;
  /** e.g. "Walking", "Cycling", "Driving", "Subway", "Train", "Flight", "Transit" */
  label: string;
  confidence: "high" | "medium" | "low";
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  /** Short plain-English explanation for the timeline UI. */
  reason: string;
  subtype?: "citibike" | "ebike" | "subway" | "bus" | "commuter_rail" | "regional_rail";
  transit?: TransitDetails;
  source?: "kinematic" | "geo-local" | "geo-server";
}

export interface TripSegment {
  kind: "trip";
  id: string;
  startTst: number;
  endTst: number;
  distanceM: number;
  /** Point timestamps along the trip (no intermediate map dots in UI). */
  pointTsts: number[];
  durationS?: number;
  transport?: TransportInference;
  /** Stop the trip departed from (route labels). */
  originStopId?: string;
  /** Stop the trip arrived at (route labels). */
  destStopId?: string;
}

/** Unaccounted time with no location fixes (signal loss / sharing paused). */
export interface GapSegment {
  kind: "gap";
  id: string;
  startTst: number;
  endTst: number;
  durationS: number;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  movedM: number;
  /** Range still open and last fix older than {@link SIGNAL_GAP_S}. */
  ongoing?: boolean;
}

/**
 * Visit-frequency cluster over a 30-day lookback (stop hotspots).
 */
export interface HotspotCluster {
  id: string;
  lat: number;
  lon: number;
  visitCount: number;
  totalDwellS: number;
  lastVisitTst: number;
  label?: string;
  category?: PlaceCategory;
}

export interface TrackAnalysis {
  deviceKey: string;
  fromTst: number;
  toTst: number;
  stops: StopSegment[];
  trips: TripSegment[];
  gaps: GapSegment[];
  hotspots: HotspotCluster[];
}

/* -------------------------------------------------------------------------- */
/* findmy-places API                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Place categories supported by findmy-places.
 *
 * @see `POST /places-api/v1/resolve` — reverse geocode + infer category.
 * @see `POST /places-api/v1/overrides` — create person-scoped override.
 * @see `DELETE /places-api/v1/overrides/{id}` — remove override.
 * @see `GET /places-api/v1/people/{user}/anchors` — home/work anchors.
 */
export type PlaceCategory =
  | "home"
  | "work"
  | "gym"
  | "church"
  | "grocery"
  | "restaurant"
  | "cafe"
  | "bar"
  | "school"
  | "hospital"
  | "park"
  | "shopping"
  | "hotel"
  | "transit"
  | "gas"
  | "office"
  | "residential"
  | "place";

export interface NearbyPlace {
  name: string;
  category: PlaceCategory;
  categoryLabel: string;
  distanceM: number;
}

export interface StopPlaceResult {
  name: string | null;
  category: PlaceCategory;
  categoryLabel: string;
  address: string | null;
  nearby: NearbyPlace[];
  source: "override" | "inferred" | "cache" | "google" | "fallback";
  confidence: "high" | "medium" | "low";
  overrideId?: number | null;
}

export interface PlaceOverrideRequest {
  user: string;
  lat: number;
  lon: number;
  radiusM: number;
  name: string;
  category: PlaceCategory;
  /** "all" = global place name (default on the server); Home/Work labels stay per person. */
  scope?: "person" | "all";
}

export interface PlaceOverride {
  id: number;
  user: string;
  lat: number;
  lon: number;
  radiusM: number;
  name: string;
  category: PlaceCategory;
  categoryLabel: string;
  scope: "person";
}

export interface PersonAnchors {
  user: string;
  home?: { lat: number; lon: number; label?: string } | null;
  work?: { lat: number; lon: number; label?: string } | null;
}

/* -------------------------------------------------------------------------- */
/* URL / date ranges (shard-3)                                                */
/* -------------------------------------------------------------------------- */

export type DateRangePreset =
  | "today"
  | "yesterday-today"
  | "7d-today"
  | "custom";

export interface DateRangeWindow {
  preset: DateRangePreset;
  /** Inclusive local-date `YYYY-MM-DD` when preset is `custom`. */
  from?: string;
  to?: string;
  /** Unix seconds — resolved window for API queries. */
  fromTst: number;
  toTst: number;
}

/**
 * Canonical URL-synced view state (query params mapped by shard-3).
 */
export interface UrlState {
  personId: string | null;
  range: DateRangePreset;
  from?: string;
  to?: string;
  selectedId: string | null;
  mock: boolean;
}

/* -------------------------------------------------------------------------- */
/* Auth (Authelia behind NAS static export)                                   */
/* -------------------------------------------------------------------------- */

export interface AuthState {
  status: "authenticated" | "expired";
  loginUrl: string;
  logoutUrl: string;
  reason?: string;
}

/* -------------------------------------------------------------------------- */
/* Mobile layout                                                              */
/* -------------------------------------------------------------------------- */

/** Bottom sheet snap positions (bar = minimized chrome). */
export type SheetSnap = "bar" | "half" | "full";

/* -------------------------------------------------------------------------- */
/* Component props (Wave 1 UI shards)                                         */
/* -------------------------------------------------------------------------- */

export interface HistoryTimelineSelection {
  id: string;
  kind: "stop" | "trip" | "gap";
}

export type ConnectionStatus = "live" | "reconnecting" | "polling" | "stale";

export interface TrackerMapProps {
  locations: RecorderLocation[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  mapRef?: RefObject<TrackerMapHandle | null>;
  historyMode: boolean;
  analysis: TrackAnalysis | null;
  selectedTimelineId: string | null;
  selectionIntent?: {
    id: string | null;
    source: "sidebar" | "map" | "search" | "url" | "clear";
    seq: number;
  };
  historyFitKey?: string | null;
  onTimelineSelect: (selection: HistoryTimelineSelection | null) => void;
  resolvedTheme: "light" | "dark";
  hudInsets?: { top: number; bottom: number; left: number; right: number };
  mobileSheetHeightPx?: number;
  mobileLayout?: boolean;
  onMobileMapBackgroundTap?: () => void;
  onMobileHistoryFeatureTap?: () => void;
  onMobileLiveMarkerTap?: () => void;
  onMobileMapUserGesture?: () => void;
  /** Resolved place names keyed by stop id (history map pills). */
  stopPlaceNames?: Record<string, string>;
  /** One map pin per physical place. */
  placeClusters?: import("@/lib/places/stopClusters").PlaceCluster[] | null;
  /** Face payload (PNG/JPEG data URL) for history stop avatars. */
  historyFace?: string | null;
  historyDisplayName?: string;
  showGpsPings?: boolean;
}

export interface TrackerMapHandle {
  fitAll: () => void;
  flyToPerson: (key: string) => void;
  flyToStop: (lat: number, lon: number) => void;
  flyToGap: (gap: GapSegment) => void;
  flyToTrip: (tripId: string) => void;
  /** Frame a stop together with the trips that arrived there and left it. */
  flyToStopContext: (stopId: string) => void;
  /** Fit the whole history range (overview). */
  fitHistory: () => void;
}

export interface AppHeaderProps {
  mock: boolean;
  onFitAll: () => void;
}

export interface BottomSheetProps {
  children: ReactNode;
  /** Plain-text peek for analytics / tests (`data-sheet-peek`). */
  barPeek?: string | null;
  /** Rich one-line summary shown in the collapsed bar header. */
  barPeekContent?: ReactNode;
  onHeightChange?: (heightPx: number, snap: SheetSnap) => void;
  sheetRef?: RefObject<HTMLDivElement | null>;
}

export interface BottomSheetHandle {
  expandForTimeline: () => void;
  minimizeToBar: () => void;
  expandToHalf: () => void;
  getSnap: () => SheetSnap;
}

export interface PeopleListProps {
  people: PersonSummary[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  loading?: boolean;
}

export interface ProfileCardProps {
  person: PersonSummary;
  place?: StopPlaceResult | null;
  ongoingGap?: GapSegment | null;
  onClose?: () => void;
}

export interface DateRangeControlProps {
  value: UrlState;
  onChange: (next: UrlState) => void;
}

export interface HistoryTimelineProps {
  analysis: TrackAnalysis;
  stopPlaces: Record<string, StopPlaceResult>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Dim timeline while a new range loads in the background. */
  loading?: boolean;
  /** Stops still awaiting place resolution. */
  placesLoading?: boolean;
}

export interface PlaceFixModalProps {
  open: boolean;
  stop: StopSegment;
  initial: StopPlaceResult | null;
  onSave: (req: PlaceOverrideRequest) => Promise<void>;
  onClearOverride: (overrideId: number) => Promise<void>;
  onClose: () => void;
}

export interface AuthExpiredBannerProps {
  auth: AuthState;
}