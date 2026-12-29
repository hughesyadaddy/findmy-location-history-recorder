"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DateRangeControl } from "@/components/history/DateRangeControl";
import { HistoryTimeline } from "@/components/history/HistoryTimeline";
import { PlaceFixModal } from "@/components/history/PlaceFixModal";
import { AppHeader } from "@/components/layout/AppHeader";
import { BottomSheet } from "@/components/layout/BottomSheet";
import { FloatingPanel } from "@/components/layout/FloatingPanel";
import { TrackerMap } from "@/components/map/TrackerMap";
import { PeopleList } from "@/components/people/PeopleList";
import { inferCategoryForPlaceName } from "@/components/history/categoryMeta";
import { ProfileCard } from "@/components/people/ProfileCard";
import { AuthExpiredBanner } from "@/components/ui/AuthExpiredBanner";
import { Skeleton } from "@/components/ui/Skeleton";
import { Avatar } from "@/components/ui/Avatar";
import {
  formatDurationSeconds,
  formatRelativeTime,
} from "@/components/ui/avatarUtils";
import { formatTripDistance } from "@/lib/track/transportMode";
import { useAppZoomPrevention } from "@/hooks/useAppZoomPrevention";
import { useHudInsets } from "@/hooks/useHudInsets";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { useTheme } from "@/hooks/useTheme";
import { useUrlState } from "@/hooks/useUrlState";
import { shouldShowPersonHistorySkeleton } from "@/components/personPanelState";
import {
  ApiError,
  AuthExpiredError,
  getAuthUrls,
  registerAuthExpiryListener,
} from "@/lib/api/client";
import {
  buildStopPlaceKey,
  categoryLabelFor,
  deletePlaceOverride,
  patchCachedStopsWithinRadius,
  GLOBAL_NAME_MAX_RADIUS_M,
  resolveStopPlaces,
  savePlaceOverride,
} from "@/lib/api/places";
import {
  buildPeopleSummaries,
  deviceKey,
  displayName,
  fetchLastLocations,
  fetchLocations,
  fetchPeopleList,
  fetchPerson30DayLocations,
  parseDeviceKey,
} from "@/lib/api/recorder";
import { DEVICE_NAME, isMockEnabled, POLL_INTERVAL_MS } from "@/lib/config";
import type { LiveConnectionStatus } from "@/lib/live/websocket";
import { mergeLiveLocations } from "@/lib/live/locationMerge";
import { createLiveUpdates } from "@/lib/live/websocket";
import { resetMockProvider } from "@/lib/mock/provider";
import { filterPeople } from "@/lib/search/peopleSearch";
import { classifyTripsWithServer } from "@/lib/places/tripsClient";
import { analyzeTrack, fetchNycTransitPack, type TransitPackIndex } from "@/lib/track";
import {
  applyPlaceClusterNames,
  clusterStopPlaces,
} from "@/lib/places/stopClusters";
import { resolveDateRange } from "@/lib/time/ranges";
import type {
  AuthState,
  BottomSheetHandle,
  ConnectionStatus,
  HistoryTimelineSelection,
  PersonSummary,
  RecorderLocation,
  StopPlaceResult,
  StopSegment,
  TrackAnalysis,
  TrackerMapHandle,
  UrlState,
} from "@/types/contracts";

function mapPlacesByStopId(
  stops: StopSegment[],
  resolved: Record<string, StopPlaceResult>,
): Record<string, StopPlaceResult> {
  const out: Record<string, StopPlaceResult> = {};
  for (const stop of stops) {
    const place = resolved[buildStopPlaceKey(stop)];
    if (place) out[stop.id] = place;
  }
  return out;
}

async function loadPeopleSummaries(): Promise<PersonSummary[]> {
  const [keys, lastRows] = await Promise.all([
    fetchPeopleList(),
    fetchLastLocations(),
  ]);
  return buildPeopleSummaries(keys, lastRows);
}

function mergeLastIntoPeople(
  prev: PersonSummary[],
  locs: RecorderLocation[],
): PersonSummary[] {
  const map = new Map(prev.map((p) => [p.key, p]));
  for (const loc of locs) {
    if (loc.device !== DEVICE_NAME) continue;
    const key = deviceKey(loc.username, loc.device);
    const existing = map.get(key);
    const next: PersonSummary = {
      key,
      username: loc.username,
      device: loc.device,
      displayName: displayName(loc),
      last: loc,
      face: loc.face ?? existing?.face ?? null,
    };
    map.set(key, existing ? { ...existing, ...next } : next);
  }
  return Array.from(map.values()).sort((a, b) =>
    a.displayName.localeCompare(b.displayName),
  );
}

function PersonHistoryError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="space-y-3 p-4" role="alert">
      <p className="text-sm text-[var(--c2-text-muted)]">{message}</p>
      <button
        type="button"
        className="c2-btn c2-btn-primary text-sm"
        onClick={onRetry}
      >
        Retry
      </button>
    </div>
  );
}

function PersonHistorySkeleton() {
  return (
    <div className="space-y-3 p-3" aria-busy aria-label="Loading history">
      <div className="c2-card space-y-2">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </div>
      <div className="flex gap-2 overflow-hidden px-1">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-20 shrink-0 rounded-full" />
        ))}
      </div>
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton key={i} className="h-14 w-full" />
      ))}
    </div>
  );
}

export function TrackerApp() {
  useAppZoomPrevention();
  const isMobile = useIsMobile();
  const { state: urlState, push, replace } = useUrlState();
  const { preference: themePreference, resolved: resolvedTheme, cycle: cycleTheme } =
    useTheme();

  const headerRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const sheetOuterRef = useRef<HTMLDivElement>(null);

  const [mock, setMock] = useState(false);
  const [people, setPeople] = useState<PersonSummary[]>([]);
  const [rosterReady, setRosterReady] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchActiveIndex, setSearchActiveIndex] = useState(0);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("polling");

  const [auth, setAuth] = useState<AuthState | null>(null);
  const [analysis, setAnalysis] = useState<TrackAnalysis | null>(null);
  const [historyLocations, setHistoryLocations] = useState<RecorderLocation[]>(
    [],
  );
  const [historyReady, setHistoryReady] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyRetryToken, setHistoryRetryToken] = useState(0);
  const [historyFetching, setHistoryFetching] = useState(false);
  const [stopPlaces, setStopPlaces] = useState<Record<string, StopPlaceResult>>(
    {},
  );
  const [placesResolving, setPlacesResolving] = useState(false);

  const [fixStop, setFixStop] = useState<StopSegment | null>(null);
  const [showGpsPings, setShowGpsPings] = useState(false);
  const [mobileSheetHeightPx, setMobileSheetHeightPx] = useState(400);
  const [panelPhase, setPanelPhase] = useState<"entering" | "active">("active");

  const mapRef = useRef<TrackerMapHandle | null>(null);
  const sheetRef = useRef<BottomSheetHandle | null>(null);
  const lastLiveAtRef = useRef(0);
  const historyPersonRef = useRef<string | null>(null);
  const thirtyDayLocationsRef = useRef<RecorderLocation[]>([]);
  const transitPackRef = useRef<TransitPackIndex | null>(null);
  const serverEnrichGenRef = useRef(0);
  const urlStateRef = useRef(urlState);
  const selectedKeyRef = useRef<string | null>(null);
  const historyReadyRef = useRef(false);

  useEffect(() => {
    void fetchNycTransitPack().then((pack) => {
      transitPackRef.current = pack;
      setHistoryLocations((prev) => {
        if (!prev.length || !historyPersonRef.current) return prev;
        const nowTst = Math.floor(Date.now() / 1000);
        const rangeWindow = resolveDateRange({
          preset: urlStateRef.current.range,
          from: urlStateRef.current.from,
          to: urlStateRef.current.to,
        });
        const nextAnalysis = analyzeTrack(
          prev,
          thirtyDayLocationsRef.current,
          {
            nowTst,
            rangeIncludesNow: rangeWindow.toTst >= nowTst - 120,
            transitPack: pack ?? undefined,
          },
        );
        setAnalysis(nextAnalysis);
        return prev;
      });
    });
  }, []);

  const hudInsets = useHudInsets({
    header: headerRef,
    panel: panelRef,
    sheet: sheetOuterRef,
    enabled: true,
  });

  const selectedKey = urlState.personId;
  const historyOpen = Boolean(selectedKey);
  const authUrls = useMemo(() => getAuthUrls(), []);

  useEffect(() => {
    urlStateRef.current = urlState;
  }, [urlState]);

  useEffect(() => {
    selectedKeyRef.current = selectedKey;
  }, [selectedKey]);

  useEffect(() => {
    historyReadyRef.current =
      Boolean(selectedKey) && historyReady && Boolean(analysis);
  }, [analysis, historyReady, selectedKey]);

  const selectedPerson = useMemo(
    () => people.find((p) => p.key === selectedKey) ?? null,
    [people, selectedKey],
  );

  const displayStopPlaces = useMemo(() => {
    if (!analysis) return stopPlaces;
    return applyPlaceClusterNames(analysis.stops, stopPlaces);
  }, [analysis, stopPlaces]);

  const placeClusters = useMemo(() => {
    if (!analysis) return [];
    return clusterStopPlaces(analysis.stops, displayStopPlaces);
  }, [analysis, displayStopPlaces]);

  const stopPlaceNames = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [id, place] of Object.entries(displayStopPlaces)) {
      if (place.name?.trim()) out[id] = place.name.trim();
    }
    return out;
  }, [displayStopPlaces]);

  const filteredPeople = useMemo(
    () => filterPeople(people, searchQuery),
    [people, searchQuery],
  );

  const patchUrl = useCallback(
    (patch: Partial<UrlState>, method: "push" | "replace" = "replace") => {
      const next: UrlState = {
        ...urlState,
        ...patch,
        mock: urlState.mock || isMockEnabled(),
      };
      if (method === "push") push(next);
      else replace(next);
    },
    [push, replace, urlState],
  );

  const selectPerson = useCallback(
    (key: string) => {
      const next: UrlState = {
        ...urlState,
        personId: key,
        range: urlState.personId === key ? urlState.range : "today",
        selectedId: null,
        mock: urlState.mock || isMockEnabled(),
      };
      if (next.range !== "custom") {
        delete next.from;
        delete next.to;
      }
      push(next);
    },
    [push, urlState],
  );

  const clearPerson = useCallback(() => {
    historyPersonRef.current = null;
    replace({
      personId: null,
      range: "today",
      selectedId: null,
      mock: urlState.mock || isMockEnabled(),
    });
    setAnalysis(null);
    setHistoryLocations([]);
    setStopPlaces({});
    setHistoryReady(false);
    setHistoryFetching(false);
  }, [replace, urlState.mock]);

  const onDateRangeChange = useCallback(
    (next: UrlState) => {
      patchUrl(
        {
          range: next.range,
          from: next.from,
          to: next.to,
          selectedId: null,
        },
        "replace",
      );
    },
    [patchUrl],
  );

  const onTimelineSelect = useCallback(
    (id: string | null) => {
      patchUrl({ selectedId: id }, "replace");
    },
    [patchUrl],
  );

  const onMapTimelineSelect = useCallback(
    (sel: HistoryTimelineSelection | null) => {
      patchUrl({ selectedId: sel?.id ?? null }, "replace");
    },
    [patchUrl],
  );

  useEffect(() => {
    if (isMockEnabled()) resetMockProvider();
    lastLiveAtRef.current = Date.now();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- client mock flag after mount
    setMock(isMockEnabled());
  }, []);

  useEffect(() => {
    return registerAuthExpiryListener((err: AuthExpiredError) => {
      setAuth({
        status: "expired",
        loginUrl: err.loginUrl,
        logoutUrl: err.logoutUrl,
        reason: err.reason,
      });
    });
  }, []);

  const refreshPeople = useCallback(async () => {
    try {
      const rows = await loadPeopleSummaries();
      setPeople(rows);
      setRosterReady(true);
      return rows;
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        setRosterReady(true);
        return [];
      }
      console.error("refreshPeople failed", err);
      setRosterReady(true);
      return [];
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- bootstrap roster on mount
    void refreshPeople();
  }, [refreshPeople]);

  useEffect(() => {
    if (auth?.status === "expired") return;

    const applyLiveStatus = (status: LiveConnectionStatus) => {
      setConnectionStatus(status);
      if (status === "live") lastLiveAtRef.current = Date.now();
    };

    const live = createLiveUpdates(
      (locs) => {
        lastLiveAtRef.current = Date.now();
        setConnectionStatus("live");
        setPeople((prev) => mergeLastIntoPeople(prev, locs));

        const key = selectedKeyRef.current;
        if (
          !key ||
          historyPersonRef.current !== key ||
          !historyReadyRef.current
        ) {
          return;
        }
        const rangeWindow = resolveDateRange({
          preset: urlStateRef.current.range,
          from: urlStateRef.current.from,
          to: urlStateRef.current.to,
        });
        const nowTst = Math.floor(Date.now() / 1000);
        if (rangeWindow.toTst < nowTst - 120) return;
        const { user, device } = parseDeviceKey(key);
        const patch = locs.filter(
          (l) => l.username === user && l.device === device,
        );
        if (!patch.length) return;

        setHistoryLocations((prev) => {
          const merged = mergeLiveLocations(prev, patch, user, device);
          thirtyDayLocationsRef.current = mergeLiveLocations(
            thirtyDayLocationsRef.current,
            patch,
            user,
            device,
          );
          const nextAnalysis = analyzeTrack(
            merged,
            thirtyDayLocationsRef.current,
            {
              nowTst,
              rangeIncludesNow: true,
              transitPack: transitPackRef.current ?? undefined,
            },
          );
          setAnalysis(nextAnalysis);
          return merged;
        });
      },
      {
        mock: isMockEnabled(),
        pollIntervalMs: POLL_INTERVAL_MS,
        poll: () => fetchLastLocations(),
        onStatus: applyLiveStatus,
      },
    );
    live.start();

    const staleTimer = setInterval(() => {
      if (Date.now() - lastLiveAtRef.current > POLL_INTERVAL_MS * 2) {
        setConnectionStatus((s) => (s === "live" ? "stale" : s));
      }
    }, 15_000);

    return () => {
      live.stop();
      clearInterval(staleTimer);
    };
  }, [auth?.status]);

  useEffect(() => {
    if (!selectedKey || auth?.status === "expired") {
      if (!selectedKey) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when person cleared
        setAnalysis(null);
        setHistoryLocations([]);
        setStopPlaces({});
        setHistoryReady(false);
        setHistoryFetching(false);
        setHistoryError(null);
        historyPersonRef.current = null;
      }
      return;
    }

    if (historyPersonRef.current !== selectedKey) {
      historyPersonRef.current = selectedKey;
      setAnalysis(null);
      setHistoryLocations([]);
      setStopPlaces({});
      setHistoryReady(false);
      setHistoryError(null);
    }

    let cancelled = false;
    setHistoryFetching(true);
    setHistoryError(null);

    const { user, device } = parseDeviceKey(selectedKey);
    const rangeWindow = resolveDateRange({
      preset: urlState.range,
      from: urlState.from,
      to: urlState.to,
    });

    void (async () => {
      try {
        const [active, thirtyDay] = await Promise.all([
          fetchLocations({
            user,
            device,
            from: rangeWindow.recorder.from,
            to: rangeWindow.recorder.to,
          }),
          fetchPerson30DayLocations(user, device),
        ]);
        if (cancelled) return;

        const nowTst = Math.floor(Date.now() / 1000);
        const rangeIncludesNow = rangeWindow.toTst >= nowTst - 120;
        const nextAnalysis = analyzeTrack(active, thirtyDay, {
          nowTst,
          rangeIncludesNow,
          transitPack: transitPackRef.current ?? undefined,
        });
        setHistoryLocations(active);
        thirtyDayLocationsRef.current = thirtyDay;
        setAnalysis(nextAnalysis);

        setPlacesResolving(true);
        const resolved = await resolveStopPlaces(user, nextAnalysis.stops);
        if (cancelled) return;
        setStopPlaces(mapPlacesByStopId(nextAnalysis.stops, resolved));
      } catch (err) {
        if (!cancelled && historyPersonRef.current === selectedKey) {
          if (!(err instanceof AuthExpiredError)) {
            const message =
              err instanceof ApiError
                ? err.message
                : "Could not load location history.";
            setHistoryError(message);
          }
          setAnalysis(null);
          setHistoryLocations([]);
          setStopPlaces({});
        }
      } finally {
        if (!cancelled) {
          setHistoryReady(true);
          setHistoryFetching(false);
          setPlacesResolving(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    auth?.status,
    selectedKey,
    urlState.from,
    urlState.range,
    urlState.to,
    historyRetryToken,
  ]);

  useEffect(() => {
    if (!analysis || !urlState.selectedId) return;
    const gap = analysis.gaps.find((g) => g.id === urlState.selectedId);
    if (gap) {
      mapRef.current?.flyToGap(gap);
      return;
    }
    const trip = analysis.trips.find((t) => t.id === urlState.selectedId);
    if (trip) {
      mapRef.current?.flyToTrip(trip.id);
      return;
    }
    const stop = analysis.stops.find((s) => s.id === urlState.selectedId);
    // Frame the stop together with the trips that arrived and left.
    if (stop) mapRef.current?.flyToStopContext(stop.id);
  }, [analysis, urlState.selectedId]);

  // Clearing a selection returns to the full overview of the range.
  const hadSelectionRef = useRef(false);
  useEffect(() => {
    if (urlState.selectedId) {
      hadSelectionRef.current = true;
      return;
    }
    if (hadSelectionRef.current) {
      hadSelectionRef.current = false;
      if (analysis) mapRef.current?.fitHistory();
    }
  }, [analysis, urlState.selectedId]);

  useEffect(() => {
    if (!analysis || !historyLocations.length || mock) return;
    const gen = ++serverEnrichGenRef.current;
    void classifyTripsWithServer(analysis.trips, historyLocations, {
      transitPack: transitPackRef.current,
    }).then((upgrades) => {
      if (gen !== serverEnrichGenRef.current) return;
      if (!Object.keys(upgrades).length) return;
      setAnalysis((prev) => {
        if (!prev) return prev;
        let changed = false;
        const trips = prev.trips.map((trip) => {
          const nextTransport = upgrades[trip.id];
          if (!nextTransport) return trip;
          // Cached server results are returned again on every run. Re-applying
          // an identical result would create a new analysis object, re-run this
          // effect and loop forever (React error #185) whenever the applied
          // result still qualifies for enrichment.
          if (
            trip.transport &&
            JSON.stringify(trip.transport) === JSON.stringify(nextTransport)
          ) {
            return trip;
          }
          changed = true;
          return { ...trip, transport: nextTransport };
        });
        return changed ? { ...prev, trips } : prev;
      });
    });
  }, [analysis, historyLocations, mock]);

  const onTripFocus = useCallback(
    (tripId: string) => {
      mapRef.current?.flyToTrip(tripId);
      if (isMobile) {
        sheetRef.current?.minimizeToBar();
      }
    },
    [isMobile],
  );

  useEffect(() => {
    if (!urlState.selectedId || !analysis || !historyReady) return;
    const valid =
      analysis.stops.some((s) => s.id === urlState.selectedId) ||
      analysis.trips.some((t) => t.id === urlState.selectedId) ||
      analysis.gaps.some((g) => g.id === urlState.selectedId);
    if (!valid) patchUrl({ selectedId: null }, "replace");
  }, [analysis, historyReady, patchUrl, urlState.selectedId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- panel enter animation tick
    setPanelPhase("entering");
    const id = requestAnimationFrame(() => setPanelPhase("active"));
    return () => cancelAnimationFrame(id);
  }, [historyOpen, selectedKey, urlState.selectedId]);

  const handleQuickRename = useCallback(
    async (stop: StopSegment, name: string) => {
      if (!selectedKey || !analysis) return;
      const trimmed = name.trim();
      if (!trimmed) return;
      const { user } = parseDeviceKey(selectedKey);
      const existing = stopPlaces[stop.id];
      const category = inferCategoryForPlaceName(trimmed, existing);
      const optimistic: StopPlaceResult = {
        name: trimmed,
        category,
        categoryLabel: categoryLabelFor(category),
        address: existing?.address ?? null,
        nearby: existing?.nearby ?? [],
        source: "override",
        confidence: "high",
      };
      // stopPlaces is keyed by stop.id; patchCachedStopsWithinRadius returns stop-key keys,
      // so map the patches back onto stop ids (otherwise the UI kept the old name until reload).
      const radiusM = GLOBAL_NAME_MAX_RADIUS_M;
      const patches = patchCachedStopsWithinRadius(
        user,
        stop.lat,
        stop.lon,
        optimistic,
        analysis.stops,
        radiusM,
      );
      setStopPlaces((prev) => {
        const next = { ...prev };
        for (const s of analysis.stops) {
          const patch = patches[buildStopPlaceKey(s)];
          if (patch) next[s.id] = patch;
        }
        return next;
      });
      try {
        await savePlaceOverride({
          user,
          lat: stop.lat,
          lon: stop.lon,
          radiusM,
          name: trimmed,
          category,
          scope: "all",
        });
        // Re-resolve so the server's global match (and nearby labels) is what is shown.
        const resolved = await resolveStopPlaces(user, analysis.stops);
        setStopPlaces(mapPlacesByStopId(analysis.stops, resolved));
      } catch {
        const resolved = await resolveStopPlaces(user, analysis.stops);
        setStopPlaces(mapPlacesByStopId(analysis.stops, resolved));
      }
    },
    [analysis, selectedKey, stopPlaces],
  );

  const handleSaveOverride = useCallback(
    async (req: Parameters<typeof savePlaceOverride>[0]) => {
      if (!selectedKey || !analysis) return;
      const { user } = parseDeviceKey(selectedKey);
      await savePlaceOverride(req);
      const resolved = await resolveStopPlaces(user, analysis.stops);
      setStopPlaces(mapPlacesByStopId(analysis.stops, resolved));
    },
    [analysis, selectedKey],
  );

  const handleClearOverride = useCallback(
    async (overrideId: number) => {
      if (!selectedKey || !analysis) return;
      const { user } = parseDeviceKey(selectedKey);
      await deletePlaceOverride(overrideId);
      const resolved = await resolveStopPlaces(user, analysis.stops);
      setStopPlaces(mapPlacesByStopId(analysis.stops, resolved));
    },
    [analysis, selectedKey],
  );

  const sheetResizeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSheetHeightChange = useCallback((px: number) => {
    if (sheetResizeTimer.current) clearTimeout(sheetResizeTimer.current);
    sheetResizeTimer.current = setTimeout(() => {
      setMobileSheetHeightPx(px);
    }, 120);
  }, []);

  const minimizeSheetOnMapGesture = useCallback(() => {
    if (sheetRef.current?.getSnap() !== "bar") {
      sheetRef.current?.minimizeToBar();
    }
  }, []);

  const onMobileLiveMarkerTap = useCallback(() => {
    if (sheetRef.current?.getSnap() === "bar") {
      sheetRef.current.expandToHalf();
    }
  }, []);

  const mapLocations =
    historyOpen && analysis
      ? historyLocations
      : (people.map((p) => p.last).filter(Boolean) as RecorderLocation[]);

  const ongoingGap = useMemo(
    () => analysis?.gaps.find((g) => g.ongoing) ?? null,
    [analysis?.gaps],
  );

  const sheetBarPeek = useMemo(() => {
    const count = people.length;
    if (selectedPerson) {
      if (urlState.selectedId && analysis) {
        const stop = analysis.stops.find((s) => s.id === urlState.selectedId);
        if (stop) {
          const place = displayStopPlaces[stop.id];
          return (
            place?.name?.trim() || stop.placeLabel || "Selected stop"
          );
        }
        const trip = analysis.trips.find((t) => t.id === urlState.selectedId);
        if (trip) {
          const label = trip.transport?.label ?? "Travel";
          const lines = trip.transport?.transit?.legs?.flatMap((l) => l.lines) ?? [];
          const lineBit =
            lines.length > 0 ? ` · ${[...new Set(lines)].join("/")}` : "";
          const dur = formatDurationSeconds(
            Math.max(0, trip.durationS ?? trip.endTst - trip.startTst),
          );
          const dist = formatTripDistance(trip.distanceM);
          return `${label}${lineBit} · ${dur} · ${dist}`;
        }
      }
      const recency = formatRelativeTime(selectedPerson.last?.tst);
      return `${selectedPerson.displayName} · ${recency}`;
    }
    return count > 0
      ? `${count} people · Tap to browse`
      : "Tap to browse people";
  }, [
    analysis,
    people.length,
    selectedPerson,
    displayStopPlaces,
    urlState.selectedId,
  ]);

  const sheetBarPeekContent = useMemo(() => {
    if (!selectedPerson) {
      return (
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--c2-sea-glass)]">
          {sheetBarPeek}
        </span>
      );
    }
    const subtitle =
      urlState.selectedId && analysis
        ? sheetBarPeek
        : formatRelativeTime(selectedPerson.last?.tst);
    return (
      <>
        <Avatar
          name={selectedPerson.displayName}
          face={selectedPerson.face}
          size={28}
          lastTst={selectedPerson.last?.tst}
        />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--c2-paper)]">
          <span className="font-semibold">{selectedPerson.displayName}</span>
          <span className="text-[var(--c2-sea-glass)]"> · {subtitle}</span>
        </span>
      </>
    );
  }, [
    analysis,
    selectedPerson,
    sheetBarPeek,
    urlState.selectedId,
  ]);

  const fixInitial =
    fixStop && displayStopPlaces[fixStop.id] ? displayStopPlaces[fixStop.id]! : null;

  const renameStopForProfile = useMemo(() => {
    if (!analysis || !urlState.selectedId) return null;
    return analysis.stops.find((s) => s.id === urlState.selectedId) ?? null;
  }, [analysis, urlState.selectedId]);

  const showPersonSkeleton = shouldShowPersonHistorySkeleton({
    selectedKey,
    rosterReady,
    historyOpen,
    historyReady,
    historyError,
  });

  const retryHistory = useCallback(() => {
    setHistoryReady(false);
    setHistoryError(null);
    setHistoryRetryToken((t) => t + 1);
  }, []);

  const historyPanel =
    selectedPerson &&
    analysis && (
      <div className="c2-phase-panel" data-phase={panelPhase}>
        <ProfileCard
          person={selectedPerson}
          place={
            urlState.selectedId
              ? (displayStopPlaces[urlState.selectedId] ?? null)
              : null
          }
          ongoingGap={ongoingGap}
          hotspotCount={analysis.hotspots.length}
          onClose={clearPerson}
          onRecenter={() => mapRef.current?.fitAll()}
          renameStop={renameStopForProfile}
          onRenamePlace={handleQuickRename}
        />
        <DateRangeControl value={urlState} onChange={onDateRangeChange} />
        <HistoryTimeline
          analysis={analysis}
          stopPlaces={displayStopPlaces}
          selectedId={urlState.selectedId}
          onSelect={onTimelineSelect}
          onTripFocus={onTripFocus}
          onFixStop={setFixStop}
          onRenameStop={handleQuickRename}
          loading={historyFetching}
          placesLoading={placesResolving}
          showGpsPings={showGpsPings}
          onToggleGpsPings={() => setShowGpsPings((v) => !v)}
        />
      </div>
    );

  const authBanner =
    auth?.status === "expired" ? <AuthExpiredBanner auth={auth} /> : null;

  const panelBody = showPersonSkeleton ? (
    <PersonHistorySkeleton />
  ) : historyError && selectedKey ? (
    <PersonHistoryError message={historyError} onRetry={retryHistory} />
  ) : (
    historyPanel ?? (
      <PeopleList
        people={filteredPeople}
        selectedKey={selectedKey}
        onSelect={selectPerson}
        loading={!rosterReady}
      />
    )
  );

  const { user: fixUser } = selectedKey
    ? parseDeviceKey(selectedKey)
    : { user: "" };

  return (
    <div
      className="relative h-[100dvh] w-full overflow-hidden bg-[var(--c2-bg)]"
      data-url-person={selectedKey ?? ""}
      data-history-ready={
        historyOpen ? (historyReady && Boolean(analysis) ? "true" : "false") : "true"
      }
      data-theme-mode={resolvedTheme}
    >
      <AppHeader
        ref={headerRef}
        mock={mock}
        onFitAll={() => mapRef.current?.fitAll()}
        people={people}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        onSelectPerson={selectPerson}
        searchActiveIndex={searchActiveIndex}
        onSearchActiveIndexChange={setSearchActiveIndex}
        connectionStatus={connectionStatus}
        logoutUrl={authUrls.logoutUrl}
        onGoOverview={clearPerson}
        themePreference={themePreference}
        onCycleTheme={cycleTheme}
      />

      <div className="absolute inset-0 z-0">
        <TrackerMap
          locations={mapLocations}
          selectedKey={selectedKey}
          onSelect={selectPerson}
          mapRef={mapRef}
          resolvedTheme={resolvedTheme}
          hudInsets={hudInsets}
          historyMode={Boolean(selectedKey && analysis)}
          analysis={selectedKey && analysis ? analysis : null}
          selectedTimelineId={urlState.selectedId}
          onTimelineSelect={onMapTimelineSelect}
          mobileLayout={isMobile}
          mobileSheetHeightPx={isMobile ? mobileSheetHeightPx : 0}
          onMobileMapBackgroundTap={
            isMobile ? minimizeSheetOnMapGesture : undefined
          }
          onMobileHistoryFeatureTap={
            isMobile ? onMobileLiveMarkerTap : undefined
          }
          onMobileLiveMarkerTap={isMobile ? onMobileLiveMarkerTap : undefined}
          onMobileMapUserGesture={
            isMobile ? minimizeSheetOnMapGesture : undefined
          }
          stopPlaceNames={stopPlaceNames}
          placeClusters={placeClusters}
          historyFace={selectedPerson?.face ?? null}
          historyDisplayName={selectedPerson?.displayName}
          showGpsPings={showGpsPings}
        />
      </div>

      <div className="pointer-events-none absolute inset-0 z-[1000]">
        {isMobile ? (
          <BottomSheet
            ref={sheetRef}
            sheetRef={sheetOuterRef}
            barPeek={sheetBarPeek}
            barPeekContent={sheetBarPeekContent}
            onHeightChange={(px) => onSheetHeightChange(px)}
          >
            {authBanner}
            {panelBody}
          </BottomSheet>
        ) : (
          <div className="flex h-full items-start justify-start p-4 pt-[4.5rem]">
            <FloatingPanel ref={panelRef} phase={panelPhase}>
              {authBanner}
              {panelBody}
            </FloatingPanel>
          </div>
        )}
      </div>

      {fixStop && fixUser ? (
        <PlaceFixModal
          open
          stop={fixStop}
          initial={fixInitial}
          user={fixUser}
          onSave={handleSaveOverride}
          onClearOverride={handleClearOverride}
          onClose={() => setFixStop(null)}
        />
      ) : null}
    </div>
  );
}