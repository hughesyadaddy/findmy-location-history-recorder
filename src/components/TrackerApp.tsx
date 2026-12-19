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
import { ProfileCard } from "@/components/people/ProfileCard";
import { AuthExpiredBanner } from "@/components/ui/AuthExpiredBanner";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { useUrlState } from "@/hooks/useUrlState";
import {
  AuthExpiredError,
  getAuthUrls,
  registerAuthExpiryListener,
} from "@/lib/api/client";
import {
  buildStopPlaceKey,
  deletePlaceOverride,
  resolveStopPlaces,
  savePlaceOverride,
} from "@/lib/api/places";
import {
  deviceKey,
  displayName,
  fetchLastLocations,
  fetchLocations,
  fetchPeopleList,
  fetchPerson30DayLocations,
  parseDeviceKey,
} from "@/lib/api/recorder";
import { DEVICE_NAME, isMockEnabled, POLL_INTERVAL_MS } from "@/lib/config";
import { createLiveUpdates } from "@/lib/live/websocket";
import { resetMockProvider } from "@/lib/mock/provider";
import { filterPeople } from "@/lib/search/peopleSearch";
import { analyzeTrack } from "@/lib/track";
import { resolveDateRange } from "@/lib/time/ranges";
import type {
  AuthState,
  BottomSheetHandle,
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
  const lastByKey = new Map<string, RecorderLocation>();
  for (const loc of lastRows) {
    if (loc.device !== DEVICE_NAME) continue;
    lastByKey.set(deviceKey(loc.username, loc.device), loc);
  }
  const keySet = new Set<string>(keys);
  for (const k of lastByKey.keys()) keySet.add(k);

  const summaries: PersonSummary[] = [];
  for (const key of keySet) {
    const { user, device } = parseDeviceKey(key);
    const last = lastByKey.get(key) ?? null;
    summaries.push({
      key,
      username: user,
      device,
      displayName: last ? displayName(last) : user,
      last,
      face: last?.face ?? null,
    });
  }
  return summaries.sort((a, b) =>
    a.displayName.localeCompare(b.displayName),
  );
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

export function TrackerApp() {
  const isMobile = useIsMobile();
  const { state: urlState, push, replace } = useUrlState();

  const [mock, setMock] = useState(false);
  const [people, setPeople] = useState<PersonSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchActiveIndex, setSearchActiveIndex] = useState(-1);
  const [connectionStatus, setConnectionStatus] =
    useState<"live" | "polling" | "stale">("polling");

  const [auth, setAuth] = useState<AuthState | null>(null);
  const [analysis, setAnalysis] = useState<TrackAnalysis | null>(null);
  const [historyLocations, setHistoryLocations] = useState<RecorderLocation[]>(
    [],
  );
  const [historyReady, setHistoryReady] = useState(false);
  const [stopPlaces, setStopPlaces] = useState<Record<string, StopPlaceResult>>(
    {},
  );

  const [fixStop, setFixStop] = useState<StopSegment | null>(null);
  const [mobileSheetHeightPx, setMobileSheetHeightPx] = useState(400);

  const mapRef = useRef<TrackerMapHandle | null>(null);
  const sheetRef = useRef<BottomSheetHandle | null>(null);
  const lastLiveAtRef = useRef(0);
  const flownToPersonRef = useRef<string | null>(null);

  const selectedKey = urlState.personId;
  const historyOpen = Boolean(selectedKey);
  const authUrls = useMemo(() => getAuthUrls(), []);

  const selectedPerson = useMemo(
    () => people.find((p) => p.key === selectedKey) ?? null,
    [people, selectedKey],
  );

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
      const p = people.find((x) => x.key === key);
      if (p?.last && flownToPersonRef.current !== key) {
        flownToPersonRef.current = key;
        mapRef.current?.flyToPerson(key);
      }
    },
    [people, push, urlState],
  );

  const clearPerson = useCallback(() => {
    flownToPersonRef.current = null;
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
      return rows;
    } catch (err) {
      if (err instanceof AuthExpiredError) return [];
      throw err;
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- bootstrap people list on mount
    void refreshPeople().then((rows) => {
      const key = urlState.personId;
      if (!key) return;
      const p = rows.find((x) => x.key === key);
      if (p?.last && flownToPersonRef.current !== key) {
        flownToPersonRef.current = key;
        mapRef.current?.flyToPerson(key);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initial mount only
  }, [refreshPeople]);

  useEffect(() => {
    if (auth?.status === "expired") return;

    const live = createLiveUpdates(
      (locs) => {
        lastLiveAtRef.current = Date.now();
        setConnectionStatus("live");
        setPeople((prev) => mergeLastIntoPeople(prev, locs));
      },
      {
        mock: isMockEnabled(),
        pollIntervalMs: POLL_INTERVAL_MS,
        poll: () => fetchLastLocations(),
      },
    );
    live.start();

    const staleTimer = setInterval(() => {
      if (Date.now() - lastLiveAtRef.current > POLL_INTERVAL_MS * 2) {
        setConnectionStatus("stale");
      }
    }, 15_000);

    return () => {
      live.stop();
      clearInterval(staleTimer);
    };
  }, [auth?.status]);

  useEffect(() => {
    if (!selectedKey || auth?.status === "expired") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when person cleared
      setAnalysis(null);
      setHistoryLocations([]);
      setStopPlaces({});
      setHistoryReady(false);
      return;
    }

    let cancelled = false;
    setHistoryReady(false);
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

        const nextAnalysis = analyzeTrack(active, thirtyDay);
        setHistoryLocations(active);
        setAnalysis(nextAnalysis);

        const resolved = await resolveStopPlaces(user, nextAnalysis.stops);
        if (cancelled) return;
        setStopPlaces(mapPlacesByStopId(nextAnalysis.stops, resolved));
      } catch {
        if (!cancelled) {
          setAnalysis(null);
          setHistoryLocations([]);
          setStopPlaces({});
        }
      } finally {
        if (!cancelled) setHistoryReady(true);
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
  ]);

  useEffect(() => {
    if (!analysis || !urlState.selectedId) return;
    const stop = analysis.stops.find((s) => s.id === urlState.selectedId);
    if (stop) mapRef.current?.flyToStop(stop.lat, stop.lon);
  }, [analysis, urlState.selectedId]);

  useEffect(() => {
    if (!urlState.selectedId || !analysis) return;
    const valid =
      analysis.stops.some((s) => s.id === urlState.selectedId) ||
      analysis.trips.some((t) => t.id === urlState.selectedId);
    if (!valid) patchUrl({ selectedId: null }, "replace");
  }, [analysis, patchUrl, urlState.selectedId]);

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

  const mapLocations = historyOpen
    ? historyLocations
    : (people.map((p) => p.last).filter(Boolean) as RecorderLocation[]);

  const sheetPeek = useMemo(() => {
    if (!urlState.selectedId || !analysis) return null;
    const stop = analysis.stops.find((s) => s.id === urlState.selectedId);
    if (!stop) return null;
    const place = stopPlaces[stop.id];
    return place?.name?.trim() || stop.placeLabel || "Selected stop";
  }, [analysis, stopPlaces, urlState.selectedId]);

  const fixInitial =
    fixStop && stopPlaces[fixStop.id] ? stopPlaces[fixStop.id]! : null;

  const panelTitle = selectedPerson
    ? selectedPerson.displayName
    : "Find My Tracker";

  const historyPanel =
    selectedPerson &&
    analysis && (
      <>
        <ProfileCard
          person={selectedPerson}
          place={
            urlState.selectedId
              ? (stopPlaces[urlState.selectedId] ?? null)
              : null
          }
          hotspotCount={analysis.hotspots.length}
          onClose={clearPerson}
          onRecenter={() => mapRef.current?.flyToPerson(selectedPerson.key)}
        />
        <DateRangeControl value={urlState} onChange={onDateRangeChange} />
        <HistoryTimeline
          analysis={analysis}
          stopPlaces={stopPlaces}
          selectedId={urlState.selectedId}
          onSelect={onTimelineSelect}
          onFixStop={setFixStop}
        />
      </>
    );

  const authBanner =
    auth?.status === "expired" ? <AuthExpiredBanner auth={auth} /> : null;

  const overviewPanel = (
    <>
      <PeopleList
        people={filteredPeople}
        selectedKey={selectedKey}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        onSelect={selectPerson}
        activeIndex={searchActiveIndex}
      />
    </>
  );

  const { user: fixUser } = selectedKey
    ? parseDeviceKey(selectedKey)
    : { user: "" };

  return (
    <div
      className="relative h-[100dvh] w-full overflow-hidden bg-[var(--c2-bg)]"
      data-url-person={selectedKey ?? ""}
      data-history-ready={
        historyOpen ? (historyReady ? "true" : "false") : "true"
      }
    >
      <AppHeader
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
      />

      <div className="absolute inset-0 z-0">
        <TrackerMap
          locations={mapLocations}
          selectedKey={selectedKey}
          onSelect={selectPerson}
          mapRef={mapRef}
          historyMode={historyOpen && historyReady}
          analysis={historyOpen && historyReady ? analysis : null}
          selectedTimelineId={urlState.selectedId}
          onTimelineSelect={onMapTimelineSelect}
          mobileLayout={isMobile}
          mobileSheetHeightPx={isMobile ? mobileSheetHeightPx : 0}
          onMobileMapBackgroundTap={
            isMobile ? minimizeSheetOnMapGesture : undefined
          }
          onMobileHistoryFeatureTap={
            isMobile ? minimizeSheetOnMapGesture : undefined
          }
          onMobileLiveMarkerTap={isMobile ? onMobileLiveMarkerTap : undefined}
          onMobileMapUserGesture={
            isMobile ? minimizeSheetOnMapGesture : undefined
          }
        />
      </div>

      <div className="pointer-events-none absolute inset-0 z-[1000]">
        {isMobile ? (
          <BottomSheet
            ref={sheetRef}
            title={panelTitle}
            barPeek={sheetPeek}
            mock={mock}
            onFitAll={() => mapRef.current?.fitAll()}
            onHeightChange={(px) => setMobileSheetHeightPx(px)}
          >
            {authBanner}
            {historyPanel ?? overviewPanel}
          </BottomSheet>
        ) : (
          <div className="flex h-full items-start justify-start p-4 pt-[4.5rem]">
            <FloatingPanel className="max-h-[calc(100dvh-5.5rem)]">
              {authBanner}
              {historyPanel ?? overviewPanel}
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