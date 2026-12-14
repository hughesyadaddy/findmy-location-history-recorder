"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HistoryView } from "@/components/history/HistoryView";
import { BottomSheet } from "@/components/layout/BottomSheet";
import { LiveMap, type LiveMapHandle } from "@/components/map/LiveMap";
import { PeopleList } from "@/components/people/PeopleList";
import { ProfileCard } from "@/components/people/ProfileCard";
import { getRecorderClient } from "@/lib/api/client";
import type { RecorderLocation } from "@/lib/api/types";
import { deviceKey } from "@/lib/api/types";
import { DEVICE_NAME, isMockEnabled, POLL_INTERVAL_MS } from "@/lib/config";
import { createLiveUpdates } from "@/lib/live/websocket";
import { resetMockStore } from "@/lib/mock/store";
import { useMediaQuery } from "@/hooks/useMediaQuery";

type View = "live" | "history";

export function TrackerApp() {
  const [mock, setMock] = useState(
    () => process.env.NEXT_PUBLIC_USE_MOCK === "1",
  );

  useEffect(() => {
    const enabled = isMockEnabled();
    setMock(enabled);
    if (enabled) {
      resetMockStore();
      void refresh();
    }
  }, [refresh]);

  const client = useMemo(() => getRecorderClient(mock), [mock]);
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const [people, setPeople] = useState<RecorderLocation[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>("live");
  const [panelOpen, setPanelOpen] = useState(true);
  const mapHandle = useRef<LiveMapHandle | null>(null);

  const selected = useMemo(
    () =>
      people.find((p) => deviceKey(p.username, p.device) === selectedKey) ??
      null,
    [people, selectedKey],
  );

  const refresh = useCallback(async () => {
    const data = await client.fetchLast();
    const filtered = data.filter((p) => p.device === DEVICE_NAME);
    setPeople(filtered);
    return filtered;
  }, [client]);

  useEffect(() => {
    const live = createLiveUpdates(mock, (locs) => {
      setPeople((prev) => {
        const map = new Map(
          prev.map((p) => [deviceKey(p.username, p.device), p]),
        );
        for (const loc of locs) {
          map.set(deviceKey(loc.username, loc.device), {
            ...map.get(deviceKey(loc.username, loc.device)),
            ...loc,
          });
        }
        return Array.from(map.values());
      });
    }, refresh, POLL_INTERVAL_MS);
    live.start();
    return () => live.stop();
  }, [mock, refresh]);

  const selectPerson = useCallback((key: string) => {
    setSelectedKey(key);
    setPanelOpen(true);
    const p = people.find((x) => deviceKey(x.username, x.device) === key);
    if (p) mapHandle.current?.flyTo(p.lon, p.lat);
  }, [people]);

  const panelContent =
    view === "history" && selected ? (
      <HistoryView
        client={client}
        people={people}
        person={selected}
        onPersonChange={(key) => {
          setSelectedKey(key);
          const p = people.find((x) => deviceKey(x.username, x.device) === key);
          if (p) mapHandle.current?.flyTo(p.lon, p.lat);
        }}
        onBack={() => setView("live")}
      />
    ) : (
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-[var(--border)] p-3">
          <h1 className="text-base font-semibold">People</h1>
          <button
            type="button"
            className="rounded-lg px-2 py-1 text-xs font-medium text-[var(--accent)]"
            onClick={() => mapHandle.current?.fitAll(people)}
          >
            Fit all
          </button>
        </div>
        <div className="min-h-0 flex-1">
          <PeopleList
            people={people}
            selectedKey={selectedKey}
            query={query}
            onQueryChange={setQuery}
            onSelect={selectPerson}
          />
        </div>
        {selected && (
          <div className="border-t border-[var(--border)] p-3">
            <ProfileCard
              person={selected}
              onShowHistory={() => setView("history")}
              onClose={() => setSelectedKey(null)}
            />
          </div>
        )}
      </div>
    );

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[var(--bg)]">
      <LiveMap
        locations={people}
        selectedKey={selectedKey}
        onSelect={selectPerson}
        mapRef={mapHandle}
      />

      {mock && (
        <div className="absolute left-2 top-2 z-10 rounded-md bg-amber-500/90 px-2 py-1 text-xs font-medium text-black">
          Mock data
        </div>
      )}

      {isDesktop ? (
        <aside
          className={`absolute bottom-0 right-0 top-0 z-10 w-full max-w-md border-l border-[var(--border)] bg-[var(--surface)] shadow-xl transition-transform ${
            panelOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
          {panelContent}
        </aside>
      ) : (
        <BottomSheet>{panelContent}</BottomSheet>
      )}
    </div>
  );
}