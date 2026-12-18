"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HistoryPanel } from "@/components/history/HistoryPanel";
import { HistoryPanelErrorBoundary } from "@/components/history/HistoryPanelErrorBoundary";
import { AppHeader } from "@/components/layout/AppHeader";
import {
  BottomSheet,
  type BottomSheetHandle,
} from "@/components/layout/BottomSheet";
import { FloatingPanel } from "@/components/layout/FloatingPanel";
import {
  TrackerMap,
  type TrackerMapHandle,
  type HistoryTrackPayload,
} from "@/components/map/TrackerMap";
import { PeopleList } from "@/components/people/PeopleList";
import { ProfileCard } from "@/components/people/ProfileCard";
import { useUrlState } from "@/hooks/useUrlState";
import { resolveRecorderClient } from "@/lib/api/client";
import type { RecorderLocation } from "@/lib/api/types";
import { deviceKey, displayName } from "@/lib/api/types";
import type { SheetSnap } from "@/lib/layout/bottomSheetSnap";
import {
  DEVICE_NAME,
  isMockEnabled,
  POLL_INTERVAL_MS,
} from "@/lib/config";
import {
  type HistorySelection,
  selectionKey,
} from "@/lib/history/timelineSelection";
import { timelineItemPeekTitle } from "@/lib/history/timelinePeek";
import {
  buildStopPlaceKey,
  type ResolvedStopPlace,
} from "@/lib/api/places";
import { createLiveUpdates } from "@/lib/live/websocket";
import { resetMockStore } from "@/lib/mock/store";
import type { HistoryRangeParam } from "@/lib/urlState";
import { useMediaQuery } from "@/hooks/useMediaQuery";

export function TrackerApp() {
  const [mock, setMock] = useState(false);
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const [people, setPeople] = useState<RecorderLocation[]>([]);
  const [query, setQuery] = useState("");
  const [historyOverlay, setHistoryOverlay] = useState<HistoryTrackPayload | null>(
    null,
  );
  const [playTst, setPlayTst] = useState<number | null>(null);
  const [stopPlaces, setStopPlaces] = useState<Record<string, ResolvedStopPlace>>(
    {},
  );
  const mapHandle = useRef<TrackerMapHandle | null>(null);
  const bottomSheetRef = useRef<BottomSheetHandle | null>(null);
  const flownToKeyRef = useRef<string | null>(null);
  const [mobileSheetHeightPx, setMobileSheetHeightPx] = useState(400);
  const [mobileSheetSnap, setMobileSheetSnap] = useState<SheetSnap>("half");

  const handleMobileSheetHeightChange = useCallback(
    (px: number, snap: SheetSnap) => {
      setMobileSheetHeightPx(px);
      setMobileSheetSnap(snap);
    },
    [],
  );

  const personDirectory = useMemo(
    () =>
      people.map((p) => ({
        key: deviceKey(p.username, p.device),
        name: displayName(p),
      })),
    [people],
  );

  const {
    state: urlState,
    applyPatch,
    openPerson,
    closePerson,
    openHistory,
    closeHistory,
  } = useUrlState(personDirectory);

  const selectedKey = urlState.p;
  const historyOpen = Boolean(urlState.h && selectedKey);
  const flyToSelectionOnce = useCallback((key: string, lon: number, lat: number) => {
    if (flownToKeyRef.current === key) return;
    flownToKeyRef.current = key;
    mapHandle.current?.flyTo(lon, lat);
  }, []);

  const refresh = useCallback(async () => {
    const data = await resolveRecorderClient().fetchLast();
    const filtered = data.filter((p) => p.device === DEVICE_NAME);
    setPeople(filtered);
    return filtered;
  }, []);

  useEffect(() => {
    const enabled = isMockEnabled();
    setMock(enabled);
    if (enabled) resetMockStore();
    void refresh().then((rows) => {
      const key = urlState.p;
      if (key) {
        const p = rows.find((x) => deviceKey(x.username, x.device) === key);
        if (p) flyToSelectionOnce(key, p.lon, p.lat);
      }
    });
    // Initial fly only after first people load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  useEffect(() => {
    const enabled = isMockEnabled();
    const live = createLiveUpdates(enabled, (locs) => {
      setPeople((prev) => {
        const map = new Map(
          prev.map((p) => [deviceKey(p.username, p.device), p]),
        );
        for (const loc of locs) {
          const key = deviceKey(loc.username, loc.device);
          map.set(key, { ...map.get(key), ...loc });
        }
        return Array.from(map.values());
      });
    }, refresh, POLL_INTERVAL_MS);
    live.start();
    return () => live.stop();
  }, [refresh]);

  const selected = useMemo(
    () =>
      people.find((p) => deviceKey(p.username, p.device) === selectedKey) ??
      null,
    [people, selectedKey],
  );

  const historySelection: HistorySelection | null = useMemo(() => {
    if (!urlState.s || !historyOverlay?.timeline) return null;
    const item = historyOverlay.timeline.find((i) => i.id === urlState.s);
    if (!item) return null;
    if (
      item.kind === "stop" ||
      item.kind === "trip" ||
      item.kind === "signalGap"
    ) {
      return { kind: item.kind, id: item.id };
    }
    return null;
  }, [urlState.s, historyOverlay?.timeline]);

  const scrollToSelectionKey = historySelection
    ? selectionKey(historySelection)
    : null;

  useEffect(() => {
    if (!urlState.s || !historyOverlay) return;
    if (!historySelection) {
      applyPatch({ s: null }, "replace");
    }
  }, [urlState.s, historyOverlay, historySelection, applyPatch]);

  const handleHistoryLoaded = useCallback((overlay: HistoryTrackPayload | null) => {
    setHistoryOverlay(overlay);
  }, []);

  const handleHistorySelectionChange = useCallback(
    (selection: HistorySelection | null) => {
      applyPatch({ s: selection?.id ?? null }, "replace");
    },
    [applyPatch],
  );

  const handleHistoryRangeChange = useCallback(
    (h: HistoryRangeParam) => {
      applyPatch({ h, s: null }, "replace");
    },
    [applyPatch],
  );

  const selectPerson = useCallback(
    (key: string) => {
      openPerson(key);
      const p = people.find((x) => deviceKey(x.username, x.device) === key);
      if (p) flyToSelectionOnce(key, p.lon, p.lat);
    },
    [people, openPerson, flyToSelectionOnce],
  );

  useEffect(() => {
    if (!historyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && urlState.s) {
        applyPatch({ s: null }, "replace");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [historyOpen, urlState.s, applyPatch]);

  const minimizeMobileSheetIfExpanded = useCallback(() => {
    if (bottomSheetRef.current?.getSnap() === "minimized") return;
    bottomSheetRef.current?.minimize();
  }, []);

  const handleMobileMapBackgroundTap = useCallback(() => {
    minimizeMobileSheetIfExpanded();
  }, [minimizeMobileSheetIfExpanded]);

  const handleMobileHistoryFeatureTap = useCallback(() => {
    minimizeMobileSheetIfExpanded();
  }, [minimizeMobileSheetIfExpanded]);

  const handleMobileMapUserGesture = useCallback(() => {
    minimizeMobileSheetIfExpanded();
  }, [minimizeMobileSheetIfExpanded]);

  const handleMobileLiveMarkerTap = useCallback(() => {
    if (bottomSheetRef.current?.getSnap() === "minimized") {
      bottomSheetRef.current.expandToHalf();
    }
  }, []);

  const mobileSheetPeek = useMemo(() => {
    if (!historySelection || !historyOverlay?.timeline) return null;
    const item = historyOverlay.timeline.find(
      (i) => i.id === historySelection.id && i.kind === historySelection.kind,
    );
    if (!item) return null;
    if (item.kind === "stop") {
      const place = stopPlaces[buildStopPlaceKey(item)];
      return timelineItemPeekTitle(item, place);
    }
    return timelineItemPeekTitle(item);
  }, [historySelection, historyOverlay?.timeline, stopPlaces]);

  const mobileSheetTitle = useMemo(() => {
    if (historyOpen && selected) {
      return `${displayName(selected)} · History`;
    }
    if (selected) return displayName(selected);
    return "Find My Tracker";
  }, [historyOpen, selected]);

  const historyForMap = useMemo(() => {
    if (!historyOpen || !historyOverlay) return null;
    return {
      points: historyOverlay.points,
      legs: historyOverlay.legs,
      timeline: historyOverlay.timeline,
      playTst,
      selection: historySelection,
    };
  }, [historyOpen, historyOverlay, playTst, historySelection]);

  const historyPanel =
    selected &&
    historyOpen &&
    urlState.h && (
      <HistoryPanel
        people={people}
        person={selected}
        historyRange={urlState.h}
        onHistoryRangeChange={handleHistoryRangeChange}
        onPersonChange={(key) => {
          applyPatch({ p: key, s: null }, "replace");
          const p = people.find((x) => deviceKey(x.username, x.device) === key);
          if (p) flyToSelectionOnce(key, p.lon, p.lat);
        }}
        onCloseHistory={closeHistory}
        onHistoryLoaded={handleHistoryLoaded}
        onPlayTstChange={setPlayTst}
        playTst={playTst}
        selection={historySelection}
        onSelectionChange={handleHistorySelectionChange}
        scrollToSelectionKey={scrollToSelectionKey}
        panelExpanded={mobileSheetSnap !== "minimized"}
        onStopPlacesChange={setStopPlaces}
      />
    );

  const profileSection = selected && !historyOpen && (
    <div className="border-b border-[var(--border)] p-3">
      <ProfileCard
        person={selected}
        onShowHistory={() => openHistory("today")}
        onClose={() => {
          closePerson();
          flownToKeyRef.current = null;
        }}
      />
    </div>
  );

  return (
    <div
      className="relative h-[100dvh] w-full overflow-hidden"
      data-url-person={selectedKey ?? ""}
    >
      <div className="absolute inset-0 z-0">
        <TrackerMap
          locations={people}
          selectedKey={selectedKey}
          onSelect={selectPerson}
          mapRef={mapHandle}
          historyMode={historyOpen}
          history={historyForMap}
          onHistorySelectionChange={handleHistorySelectionChange}
          mobileLayout={!isDesktop}
          mobileSheetHeightPx={isDesktop ? 0 : mobileSheetHeightPx}
          onMobileMapBackgroundTap={
            isDesktop ? undefined : handleMobileMapBackgroundTap
          }
          onMobileHistoryFeatureTap={
            isDesktop ? undefined : handleMobileHistoryFeatureTap
          }
          onMobileLiveMarkerTap={
            isDesktop ? undefined : handleMobileLiveMarkerTap
          }
          onMobileMapUserGesture={
            isDesktop ? undefined : handleMobileMapUserGesture
          }
        />
      </div>

      <div className="pointer-events-none absolute inset-0 z-20 flex flex-col">
        {isDesktop ? (
          <div className="flex min-h-0 flex-1 justify-end p-4 pt-3">
            <FloatingPanel className="h-full max-h-full w-full max-w-[400px] min-h-0">
              <AppHeader
                mock={mock}
                onFitAll={() => mapHandle.current?.fitAll(people)}
              />
              <div className="min-h-0 flex-1">
                {historyPanel ? (
                  <HistoryPanelErrorBoundary onBack={closeHistory}>
                    {historyPanel}
                  </HistoryPanelErrorBoundary>
                ) : (
                  <>
                    {profileSection}
                    <PeopleList
                      people={people}
                      selectedKey={selectedKey}
                      query={query}
                      onQueryChange={setQuery}
                      onSelect={selectPerson}
                    />
                  </>
                )}
              </div>
            </FloatingPanel>
          </div>
        ) : (
          <BottomSheet
            ref={bottomSheetRef}
            title={mobileSheetTitle}
            minimizedPeek={mobileSheetPeek}
            mock={mock}
            onFitAll={() => mapHandle.current?.fitAll(people)}
            onHeightChange={handleMobileSheetHeightChange}
          >
            {historyPanel ? (
              <HistoryPanelErrorBoundary onBack={closeHistory}>
                {historyPanel}
              </HistoryPanelErrorBoundary>
            ) : (
              <>
                {profileSection}
                <PeopleList
                  people={people}
                  selectedKey={selectedKey}
                  query={query}
                  onQueryChange={setQuery}
                  onSelect={selectPerson}
                />
              </>
            )}
          </BottomSheet>
        )}
      </div>
    </div>
  );
}