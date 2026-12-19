"use client";

import clsx from "clsx";
import { LogOut, Maximize2, Monitor, Moon, Radio, Sun } from "lucide-react";
import { apiUrl } from "@/lib/config";
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import {
  HEADER_SEARCH_DROPDOWN_BASE_CLASS,
  HEADER_SEARCH_DROPDOWN_MOBILE_ANCHOR_CLASS,
} from "@/components/layout/appHeaderSearchDropdown";
import { Avatar } from "@/components/ui/Avatar";
import type { AppHeaderProps, ConnectionStatus, PersonSummary } from "@/types/contracts";
import { filterPeople } from "@/lib/search/peopleSearch";
import type { ThemePreference } from "@/hooks/useTheme";

export type AppHeaderSearchProps = AppHeaderProps & {
  people?: PersonSummary[];
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  onSelectPerson?: (key: string) => void;
  searchActiveIndex?: number;
  onSearchActiveIndexChange?: (index: number) => void;
  connectionStatus?: ConnectionStatus;
  logoutUrl?: string;
  onGoOverview?: () => void;
  themePreference?: ThemePreference;
  onCycleTheme?: () => void;
};

export const AppHeader = forwardRef<HTMLElement, AppHeaderSearchProps>(
  function AppHeader(
    {
      mock,
      onFitAll,
      people = [],
      searchQuery = "",
      onSearchQueryChange,
      onSelectPerson,
      searchActiveIndex = 0,
      onSearchActiveIndexChange,
      connectionStatus = "polling",
      logoutUrl = "/auth/logout",
      onGoOverview,
      themePreference = "system",
      onCycleTheme,
    },
    ref,
  ) {
    const listId = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const navRef = useRef<HTMLDivElement>(null);
    const searchWrapRef = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [desktopDropdownPos, setDesktopDropdownPos] =
      useState<Pick<CSSProperties, "top" | "left" | "width"> | null>(null);

    const matches = useMemo(
      () => filterPeople(people, searchQuery),
      [people, searchQuery],
    );

    const showDropdown =
      open && searchQuery.trim().length > 0 && matches.length > 0;

    const activeIndex =
      matches.length > 0
        ? Math.min(Math.max(0, searchActiveIndex), matches.length - 1)
        : -1;

    const pick = useCallback(
      (key: string) => {
        onSelectPerson?.(key);
        onSearchQueryChange?.("");
        onSearchActiveIndexChange?.(0);
        setOpen(false);
        inputRef.current?.blur();
      },
      [
        onSearchActiveIndexChange,
        onSearchQueryChange,
        onSelectPerson,
      ],
    );

    useEffect(() => {
      if (showDropdown && searchActiveIndex < 0 && matches.length > 0) {
        onSearchActiveIndexChange?.(0);
      }
    }, [
      matches.length,
      onSearchActiveIndexChange,
      searchActiveIndex,
      showDropdown,
    ]);

    useLayoutEffect(() => {
      if (!showDropdown) {
        setDesktopDropdownPos(null);
        return;
      }

      const mq = window.matchMedia("(min-width: 640px)");

      const update = () => {
        if (!mq.matches) {
          setDesktopDropdownPos(null);
          return;
        }
        const nav = navRef.current;
        const search = searchWrapRef.current;
        if (!nav || !search) return;
        const navBox = nav.getBoundingClientRect();
        const searchBox = search.getBoundingClientRect();
        const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const gapPx = rootPx * 0.35;
        setDesktopDropdownPos({
          top: searchBox.bottom - navBox.top + gapPx,
          left: searchBox.left - navBox.left,
          width: searchBox.width,
        });
      };

      update();
      const nav = navRef.current;
      const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
      if (nav && ro) ro.observe(nav);
      window.addEventListener("resize", update);
      mq.addEventListener("change", update);
      return () => {
        ro?.disconnect();
        window.removeEventListener("resize", update);
        mq.removeEventListener("change", update);
      };
    }, [showDropdown, matches.length, searchQuery]);

    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") {
        onSearchQueryChange?.("");
        onSearchActiveIndexChange?.(0);
        setOpen(false);
        inputRef.current?.blur();
        return;
      }
      if (!showDropdown) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = Math.min(matches.length - 1, activeIndex + 1);
        onSearchActiveIndexChange?.(next);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const next = Math.max(0, activeIndex - 1);
        onSearchActiveIndexChange?.(next);
      } else if (e.key === "Enter" && matches.length > 0) {
        e.preventDefault();
        const idx = activeIndex >= 0 ? activeIndex : 0;
        const row = matches[idx];
        if (row) pick(row.key);
      }
    };

    const connectionLabel =
      connectionStatus === "live"
        ? "Live"
        : connectionStatus === "reconnecting"
          ? "Reconnecting"
          : connectionStatus === "stale"
            ? "Stale"
            : "Polling";

    const connectionClass =
      connectionStatus === "live"
        ? "bg-[color-mix(in_srgb,var(--c2-green)_25%,transparent)] text-[var(--c2-green-ink)]"
        : connectionStatus === "reconnecting"
          ? "bg-[color-mix(in_srgb,var(--c2-amber)_20%,transparent)] text-[var(--c2-amber)]"
          : connectionStatus === "stale"
            ? "bg-[color-mix(in_srgb,var(--c2-amber)_18%,transparent)] text-[var(--c2-amber)]"
            : "bg-[color-mix(in_srgb,var(--c2-sky)_18%,transparent)] text-[var(--c2-sky)]";

    const themeIcon =
      themePreference === "light" ? (
        <Sun className="h-3.5 w-3.5" aria-hidden />
      ) : themePreference === "dark" ? (
        <Moon className="h-3.5 w-3.5" aria-hidden />
      ) : (
        <Monitor className="h-3.5 w-3.5" aria-hidden />
      );

    const themeAria =
      themePreference === "light"
        ? "Theme: light. Switch to dark mode"
        : themePreference === "dark"
          ? "Theme: dark. Switch to system theme"
          : "Theme: system. Switch to light mode";

    return (
      <header
        ref={ref}
        className="pointer-events-none fixed inset-x-0 top-0 z-[1000] flex justify-center px-3 pt-[max(0.75rem,env(safe-area-inset-top))]"
        data-testid="app-header"
      >
        <div
          ref={navRef}
          className="c2-glass-nav c2-mobile-chrome relative pointer-events-auto w-full max-w-3xl"
        >
          <button
            type="button"
            className="shrink-0 rounded-full border-0 bg-transparent p-0"
            aria-label="Kilroy the Creeper - FindMy Location History Recorder"
            onClick={() => onGoOverview?.()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={apiUrl("/logo-mark.png")}
              alt=""
              className="h-8 w-8 shrink-0 rounded-full object-cover"
            />
          </button>

          <div ref={searchWrapRef} className="min-w-0 flex-1">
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
                activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined
              }
              placeholder="Search by name"
              className="c2-input !min-h-[2.25rem] !rounded-full !py-1.5 !text-base md:!min-h-[2.5rem]"
              value={searchQuery}
              onChange={(e) => {
                onSearchQueryChange?.(e.target.value);
                setOpen(true);
                onSearchActiveIndexChange?.(0);
              }}
              onFocus={() => setOpen(true)}
              onBlur={() => window.setTimeout(() => setOpen(false), 150)}
              onKeyDown={onKeyDown}
            />
          </div>

          {showDropdown ? (
            <ul
              id={`${listId}-listbox`}
              role="listbox"
              data-testid="header-search-listbox"
              data-anchor="glass-nav"
              className={clsx(
                HEADER_SEARCH_DROPDOWN_BASE_CLASS,
                HEADER_SEARCH_DROPDOWN_MOBILE_ANCHOR_CLASS,
              )}
              style={{
                overscrollBehavior: "contain",
                ...(desktopDropdownPos ?? {}),
              }}
            >
              {matches.map((p, i) => {
                const active = i === activeIndex;
                return (
                  <li key={p.key}>
                    <button
                      type="button"
                      id={`${listId}-opt-${i}`}
                      role="option"
                      aria-selected={active}
                      className={clsx(
                        "flex min-h-[44px] w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm transition-colors",
                        active
                          ? "bg-[color-mix(in_srgb,var(--c2-amber)_22%,transparent)] text-[var(--c2-paper)]"
                          : "text-[var(--c2-lead)] hover:bg-[color-mix(in_srgb,var(--c2-harbor)_55%,transparent)]",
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

          <button
            type="button"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--c2-border)] text-[var(--c2-lead)]"
            aria-label={themeAria}
            onClick={() => onCycleTheme?.()}
          >
            {themeIcon}
          </button>

          <span
            className={clsx(
              "hidden max-w-[5rem] truncate md:inline-flex",
              "shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-wide",
              connectionClass,
            )}
            title={connectionLabel}
          >
            <Radio className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">{connectionLabel}</span>
          </span>
          <span
            className={clsx(
              "inline-flex h-2.5 w-2.5 shrink-0 rounded-full md:hidden",
              connectionStatus === "live"
                ? "bg-[var(--c2-green)]"
                : connectionStatus === "stale" || connectionStatus === "reconnecting"
                  ? "bg-[var(--c2-amber)]"
                  : "bg-[var(--c2-sky)]",
            )}
            title={connectionLabel}
            aria-label={connectionLabel}
          />

          {mock ? (
            <span className="hidden shrink-0 rounded-full bg-[color-mix(in_srgb,var(--c2-amber)_20%,transparent)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--c2-amber)] sm:inline">
              Mock
            </span>
          ) : null}

          <button
            type="button"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--c2-border)] text-[var(--c2-lead)] sm:hidden"
            aria-label="Fit all on map"
            onClick={onFitAll}
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden />
          </button>

          <button
            type="button"
            className="hidden shrink-0 rounded-full border border-[var(--c2-border)] px-3 py-1.5 text-xs font-semibold text-[var(--c2-lead)] sm:inline-flex"
            onClick={onFitAll}
          >
            Fit all
          </button>

          <a
            href={logoutUrl}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--c2-border)] text-[var(--c2-muted)] no-underline hover:text-[var(--c2-paper)] sm:hidden"
            aria-label="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden />
          </a>

          <a
            href={logoutUrl}
            className="hidden shrink-0 text-xs font-semibold text-[var(--c2-muted)] no-underline hover:text-[var(--c2-paper)] sm:inline"
          >
            Sign out
          </a>
        </div>
      </header>
    );
  },
);