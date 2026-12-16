"use client";

import clsx from "clsx";
import { Avatar } from "@/components/ui/Avatar";
import type { RecorderLocation } from "@/lib/api/types";
import { displayName, deviceKey } from "@/lib/api/types";
import { formatRelativeTime } from "@/lib/format";
import { nameMatchesQuery } from "@/lib/search/normalizeName";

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
  const filtered = people
    .filter((p) => nameMatchesQuery(displayName(p), query))
    .sort((a, b) => displayName(a).localeCompare(displayName(b)));

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-[var(--border)] px-4 py-3">
        <label className="sr-only" htmlFor="people-search">
          Search people
        </label>
        <input
          id="people-search"
          type="search"
          placeholder="Search by name"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          className="fmt-search"
        />
      </div>
      <ul className="fmt-scroll flex-1 list-none" role="listbox" aria-label="People">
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
                  "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors",
                  selected
                    ? "bg-[var(--accent-muted)]"
                    : "hover:bg-[var(--surface-hover)]",
                )}
              >
                <Avatar name={displayName(p)} face={p.face} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{displayName(p)}</p>
                  <p className="text-sm text-[var(--muted)]">
                    {formatRelativeTime(p.tst)}
                  </p>
                </div>
                {p.batt !== undefined && (
                  <span className="text-xs font-medium text-[var(--muted)]">
                    {p.batt}%
                  </span>
                )}
              </button>
              {p.addr && (
                <p className="truncate px-4 pb-2 pl-[4.25rem] text-xs text-[var(--muted)]">
                  {p.addr}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}