"use client";

import clsx from "clsx";
import { Avatar } from "@/components/ui/Avatar";
import type { RecorderLocation } from "@/lib/api/types";
import { displayName, deviceKey } from "@/lib/api/types";
import { formatRelativeTime } from "@/lib/format";

type Props = {
  people: RecorderLocation[];
  selectedKey: string | null;
  query: string;
  onQueryChange: (q: string) => void;
  onSelect: (key: string) => void;
};

export function PeopleList({
  people,
  selectedKey,
  query,
  onQueryChange,
  onSelect,
}: Props) {
  const q = query.trim().toLowerCase();
  const filtered = people
    .filter((p) => displayName(p).toLowerCase().includes(q))
    .sort((a, b) => displayName(a).localeCompare(displayName(b)));

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-[var(--border)] p-3">
        <label className="sr-only" htmlFor="people-search">
          Search people
        </label>
        <input
          id="people-search"
          type="search"
          placeholder="Search by name…"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-sm outline-none ring-[var(--accent)] focus:ring-2"
        />
      </div>
      <ul className="flex-1 overflow-y-auto" role="listbox" aria-label="People">
        {filtered.map((p) => {
          const key = deviceKey(p.username, p.device);
          const selected = selectedKey === key;
          return (
            <li key={key}>
              <button
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => onSelect(key)}
                className={clsx(
                  "flex w-full items-start gap-3 border-b border-[var(--border)] px-3 py-3 text-left transition-colors",
                  selected
                    ? "bg-[var(--accent-muted)]"
                    : "hover:bg-[var(--surface-elevated)]",
                )}
              >
                <Avatar name={displayName(p)} face={p.face} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{displayName(p)}</div>
                  <div className="text-xs text-[var(--muted)]">
                    {formatRelativeTime(p.tst)}
                  </div>
                  {p.batt !== undefined && (
                    <div className="text-xs text-[var(--muted)]">
                      Battery {p.batt}%
                    </div>
                  )}
                  {p.addr && (
                    <div className="mt-0.5 truncate text-xs text-[var(--muted)]">
                      {p.addr}
                    </div>
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}