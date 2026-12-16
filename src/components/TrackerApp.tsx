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
import { resolveRecorderClient } from "@/lib/api/client";
import type { RecorderLocation } from "@/lib/api/types";
import { deviceKey, displayName } from "@/lib/api/types";
import { snapToHeightPx } from "@/lib/layout/bottomSheetSnap";
import {
  DEVICE_NAME,
  isMockEnabled,
  POLL_INTERVAL_MS,
} from "@/lib/config";
import {
  type HistorySelection,
  selectionKey,
} from "@/lib/history/timelineSelection";
import { createLiveUpdates } from "@/lib/live/websocket";
import { resetMockStore } from "@/lib/mock/store";
import { useMediaQuery } from "@/hooks/useMediaQuery";

type View = "live" | "history";

export function TrackerApp() {
  const [mock, setMock] = useState(false);
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const [people, setPeople] = useState<RecorderLocation[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("select");
  });
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(() => {
    if (typeof window === "undefined") return "live";
    const sp = new URLSearchParams(window.location.search);
    return sp.get("view") === "history" && sp.get("select") ? "history" : "live";
  });
  const [historyOverlay, setHistoryOverlay] = useState<HistoryTrackPayload | null>(
    null,
  );
  const [historySelection, setHistorySelection] =
    useState<HistorySelection | null>(null);
  const [scrollToSelectionKey, setScrollToSelectionKey] = useState<
    string | null
  >(null);
  const [playTst, setPlayTst] = useState<number | null>(null);
  const mapHandle = useRef<TrackerMapHandle | null>(null);
  const bottomSheetRef = useRef<BottomSheetHandle | null>(null);
  const flownToKeyRef = useRef<string | null>(null);
  const [mobileSheetHeightPx, setMobileSheetHeightPx] = useState(() =>
    typeof window !== "undefined"
      ? snapToHeightPx("half", window.innerHeight, 0)
      : 400,
  );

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
      const sp = new URLSearchParams(window.location.search);
      const select = sp.get("select") ?? selectedKey;
      const viewParam = sp.get("view");
      if (select) {
        setSelectedKey(select);
        const p = rows.find((x) => deviceKey(x.username, x.device) === select);
        if (p) flyToSelectionOnce(select, p.lon, p.lat);
      }
      if (viewParam === "history" && select) setView("history");
    });
  }, [refresh, flyToSelectionOnce]);

  useEffect(() => {
    const live = createLiveUpdates(mock, (locs) => {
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
  }, [mock, refresh]);

  const selected = useMemo(
    () =>
      people.find((p) => deviceKey(p.username, p.device) === selectedKey) ??
      null,
    [people, selectedKey],
  );

  const selectPerson = useCallback(
    (key: string) => {
      setSelectedKey(key);
      setHistorySelection(null);
      const p = people.find((x) => deviceKey(x.username, x.device) === key);
      if (p) flyToSelectionOnce(key, p.lon, p.lat);
    },
    [people, flyToSelectionOnce],
  );

  const handleHistoryLoaded = useCallback((overlay: HistoryTrackPayload | null) => {
    setHistoryOverlay(overlay);
    setHistorySelection(null);
    setScrollToSelectionKey(null);
  }, []);

  const handleHistorySelectionChange = useCallback(
    (selection: HistorySelection | null) => {
      setHistorySelection(selection);
      if (selection) {
        setScrollToSelectionKey(selectionKey(selection));
        if (!isDesktop) {
          bottomSheetRef.current?.expandForTimeline();
        }
      } else {
        setScrollToSelectionKey(null);
      }
    },
    [isDesktop],
  );

  useEffect(() => {
    if (view !== "history") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHistorySelection(null);
        setScrollToSelectionKey(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);

  const mobileSheetTitle = useMemo(() => {
    if (view === "history" && selected) {
      return `${displayName(selected)} · History`;
    }
    if (selected) return displayName(selected);
    return "Find My Tracker";
  }, [view, selected]);

  const historyForMap = useMemo(() => {
    if (view !== "history" || !historyOverlay) return null;
    return {
      points: historyOverlay.points,
      legs: historyOverlay.legs,
      timeline: historyOverlay.timeline,
      playTst,
      selection: historySelection,
    };
  }, [view, historyOverlay, playTst, historySelection]);

  const historyPanelCommon = selected && people.length > 0 && (
    <HistoryPanel
      people={people}
      person={selected}
      onPersonChange={(key) => {
        setHistorySelection(null);
        setSelectedKey(key);
        const p = people.find((x) => deviceKey(x.username, x.device) === key);
        if (p) flyToSelectionOnce(key, p.lon, p.lat);
      }}
      onBack={() => {
        setView("live");
        setHistoryOverlay(null);
        setPlayTst(null);
        setHistorySelection(null);
      }}
      onHistoryLoaded={handleHistoryLoaded}
      onPlayTstChange={setPlayTst}
      playTst={playTst}
      selection={historySelection}
      onSelectionChange={handleHistorySelectionChange}
      scrollToSelectionKey={scrollToSelectionKey}
    />
  );

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden">
      <div className="absolute inset-0 z-0">
        <TrackerMap
          locations={people}
          selectedKey={selectedKey}
          onSelect={selectPerson}
          mapRef={mapHandle}
          historyMode={view === "history"}
          history={historyForMap}
          onHistorySelectionChange={handleHistorySelectionChange}
          mobileLayout={!isDesktop}
          mobileSheetHeightPx={isDesktop ? 0 : mobileSheetHeightPx}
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
                {view === "history" && historyPanelCommon ? (
                  <HistoryPanelErrorBoundary
                    onBack={() => {
                      setView("live");
                      setHistoryOverlay(null);
                      setPlayTst(null);
                      setHistorySelection(null);
                    }}
                  >
                    {historyPanelCommon}
                  </HistoryPanelErrorBoundary>
                ) : (
                  <>
                    {selected && (
                      <div className="border-b border-[var(--border)] p-3">
                        <ProfileCard
                          person={selected}
                          onShowHistory={() => setView("history")}
                          onClose={() => {
                            setSelectedKey(null);
                            flownToKeyRef.current = null;
                          }}
                        />
                      </div>
                    )}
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
            mock={mock}
            onFitAll={() => mapHandle.current?.fitAll(people)}
            onHeightChange={(px) => setMobileSheetHeightPx(px)}
          >
            {view === "history" && historyPanelCommon ? (
                <HistoryPanelErrorBoundary
                  onBack={() => {
                    setView("live");
                    setHistoryOverlay(null);
                    setPlayTst(null);
                    setHistorySelection(null);
                  }}
                >
                  {historyPanelCommon}
                </HistoryPanelErrorBoundary>
              ) : (
                <>
                  {selected && (
                    <div className="border-b border-[var(--border)] p-3">
                      <ProfileCard
                        person={selected}
                        onShowHistory={() => setView("history")}
                        onClose={() => {
                          setSelectedKey(null);
                          flownToKeyRef.current = null;
                        }}
                      />
                    </div>
                  )}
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