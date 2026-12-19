"use client";

import clsx from "clsx";
import { Avatar } from "@/components/ui/Avatar";
import { formatRelativeTime } from "@/components/ui/avatarUtils";
import type { PeopleListProps } from "@/types/contracts";
import { nameMatchesQuery } from "@/components/layout/peopleSearch";

export function PeopleList({
  people,
  selectedKey,
  query,
  onQueryChange,
  onSelect,
  activeIndex = -1,
}: PeopleListProps) {
  const filtered = people
    .filter((p) => nameMatchesQuery(p.displayName, query))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-[var(--c2-border)] px-4 py-3">
        <label className="sr-only" htmlFor="people-search">
          Search people
        </label>
        <input
          id="people-search"
          type="search"
          placeholder="Search by name"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          className="c2-input text-base"
        />
      </div>
      <ul
        className="min-h-0 flex-1 list-none overflow-y-auto"
        role="listbox"
        aria-label="People"
      >
        {filtered.map((p, i) => {
          const selected = selectedKey === p.key;
          const active = i === activeIndex;
          return (
            <li key={p.key}>
              <button
                type="button"
                role="option"
                aria-selected={selected || active}
                onClick={() => onSelect(p.key)}
                className={clsx(
                  "flex w-full items-center gap-3 px-4 py-3 text-left transition-[transform,background] duration-150",
                  selected || active
                    ? "bg-[rgb(255_185_56/0.14)]"
                    : "hover:-translate-y-px hover:bg-[rgb(21_59_103/0.45)]",
                )}
              >
                <Avatar
                  name={p.displayName}
                  face={p.face}
                  size={40}
                  lastTst={p.last?.tst}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-[var(--c2-paper)]">
                    {p.displayName}
                  </p>
                  <p className="text-sm text-[var(--c2-muted)]">
                    {formatRelativeTime(p.last?.tst)}
                  </p>
                </div>
                {p.last?.batt !== undefined ? (
                  <span className="text-xs font-medium text-[var(--c2-muted)]">
                    {p.last.batt}%
                  </span>
                ) : null}
              </button>
              {p.last?.addr ? (
                <p className="truncate px-4 pb-2 pl-[4.25rem] text-xs text-[var(--c2-muted)]">
                  {p.last.addr}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}