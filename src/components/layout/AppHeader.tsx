"use client";

import clsx from "clsx";
import { Radio } from "lucide-react";
import { apiUrl } from "@/lib/config";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Avatar } from "@/components/ui/Avatar";
import type { AppHeaderProps, PersonSummary } from "@/types/contracts";
import { nameMatchesQuery } from "./peopleSearch";

export type AppHeaderSearchProps = AppHeaderProps & {
  people?: PersonSummary[];
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  onSelectPerson?: (key: string) => void;
  searchActiveIndex?: number;
  onSearchActiveIndexChange?: (index: number) => void;
  connectionStatus?: "live" | "polling" | "stale";
  logoutUrl?: string;
  onGoOverview?: () => void;
};

export function AppHeader({
  mock,
  onFitAll,
  people = [],
  searchQuery = "",
  onSearchQueryChange,
  onSelectPerson,
  searchActiveIndex = -1,
  onSearchActiveIndexChange,
  connectionStatus = "polling",
  logoutUrl = "/auth/logout",
  onGoOverview,
}: AppHeaderSearchProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);

  const matches = useMemo(
    () =>
      people
        .filter((p) => nameMatchesQuery(p.displayName, searchQuery))
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [people, searchQuery],
  );

  const showDropdown = open && searchQuery.trim().length > 0 && matches.length > 0;

  const pick = useCallback(
    (key: string) => {
      onSelectPerson?.(key);
      setOpen(false);
    },
    [onSelectPerson],
  );

  useEffect(() => {
    if (!showDropdown && searchActiveIndex >= 0) {
      onSearchActiveIndexChange?.(-1);
    }
  }, [showDropdown, searchActiveIndex, onSearchActiveIndexChange]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = Math.min(matches.length - 1, searchActiveIndex + 1);
      onSearchActiveIndexChange?.(next);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.max(0, searchActiveIndex - 1);
      onSearchActiveIndexChange?.(next);
    } else if (e.key === "Enter" && searchActiveIndex >= 0) {
      e.preventDefault();
      const row = matches[searchActiveIndex];
      if (row) pick(row.key);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const connectionLabel =
    connectionStatus === "live"
      ? "Live"
      : connectionStatus === "stale"
        ? "Stale"
        : "Connected";

  const connectionClass =
    connectionStatus === "live"
      ? "bg-[rgb(46_158_91/0.25)] text-[var(--c2-green-ink)]"
      : connectionStatus === "stale"
        ? "bg-[rgb(255_185_56/0.18)] text-[var(--c2-amber)]"
        : "bg-[rgb(91_155_255/0.18)] text-[var(--c2-sky)]";

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-[1000] flex justify-center px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <div className="c2-glass-nav pointer-events-auto w-full max-w-3xl flex-wrap">
        <button
          type="button"
          className="shrink-0 rounded-full border-0 bg-transparent p-0"
          aria-label="Find My Tracker overview"
          onClick={() => onGoOverview?.()}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={apiUrl("/logo-mark.png")}
            alt="Find My Tracker"
            className="h-8 w-8 shrink-0 rounded-full object-cover"
          />
        </button>

        <div className="relative min-w-[10rem] flex-1">
          <label className="sr-only" htmlFor={`${listId}-search`}>
            Search people
          </label>
          <input
            ref={inputRef}
            id={`${listId}-search`}
            type="search"
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls={`${listId}-listbox`}
            aria-activedescendant={
              searchActiveIndex >= 0 ? `${listId}-opt-${searchActiveIndex}` : undefined
            }
            placeholder="Search by name"
            className="c2-input !min-h-[2.5rem] !rounded-full !text-base"
            value={searchQuery}
            onChange={(e) => {
              onSearchQueryChange?.(e.target.value);
              setOpen(true);
              onSearchActiveIndexChange?.(-1);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={onKeyDown}
          />
          {showDropdown ? (
            <ul
              id={`${listId}-listbox`}
              role="listbox"
              className="absolute left-0 right-0 top-[calc(100%+0.35rem)] max-h-64 overflow-y-auto rounded-2xl border border-[var(--c2-border)] bg-[rgb(6_16_31/0.98)] p-1 shadow-xl"
            >
              {matches.map((p, i) => {
                const active = i === searchActiveIndex;
                return (
                  <li key={p.key}>
                    <button
                      type="button"
                      id={`${listId}-opt-${i}`}
                      role="option"
                      aria-selected={active}
                      className={clsx(
                        "flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm transition-colors",
                        active
                          ? "bg-[rgb(255_185_56/0.22)] text-[var(--c2-paper)]"
                          : "text-[var(--c2-lead)] hover:bg-[rgb(21_59_103/0.55)]",
                      )}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(p.key)}
                    >
                      <Avatar
                        name={p.displayName}
                        face={p.face}
                        size={32}
                        lastTst={p.last?.tst}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {p.displayName}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        <span
          className={clsx(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide",
            connectionClass,
          )}
        >
          <Radio className="h-3 w-3" aria-hidden />
          {connectionLabel}
        </span>

        {mock ? (
          <span className="shrink-0 rounded-full bg-[rgb(255_185_56/0.2)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--c2-amber)]">
            Mock
          </span>
        ) : null}

        <button
          type="button"
          className="shrink-0 rounded-full border border-[var(--c2-border)] px-3 py-1.5 text-xs font-semibold text-[var(--c2-lead)]"
          onClick={onFitAll}
        >
          Fit all
        </button>

        <a
          href={logoutUrl}
          className="shrink-0 text-xs font-semibold text-[var(--c2-muted)] no-underline hover:text-[var(--c2-paper)]"
        >
          Sign out
        </a>
      </div>
    </header>
  );
}