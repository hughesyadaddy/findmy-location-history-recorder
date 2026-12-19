"use client";

import clsx from "clsx";
import { Avatar } from "@/components/ui/Avatar";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatRelativeTime } from "@/components/ui/avatarUtils";
import type { PeopleListProps } from "@/types/contracts";

export function PeopleList({
  people,
  selectedKey,
  onSelect,
  loading = false,
}: PeopleListProps) {
  if (loading) {
    return (
      <ul className="list-none space-y-2 p-3" aria-busy aria-label="Loading people">
        {Array.from({ length: 6 }).map((_, i) => (
          <li key={i} className="flex gap-3 px-1 py-2">
            <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-3 w-2/5" />
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ul
        className="min-h-0 flex-1 list-none overflow-y-auto"
        role="listbox"
        aria-label="People"
      >
        {people.length === 0 ? (
          <li className="px-4 py-8 text-center text-sm text-[var(--c2-muted)]">
            No matches
          </li>
        ) : null}
        {people.map((p) => {
          const selected = selectedKey === p.key;
          return (
            <li key={p.key}>
              <button
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => onSelect(p.key)}
                className={clsx(
                  "flex w-full items-center gap-3 px-4 py-3 text-left transition-[transform,background] duration-150",
                  selected
                    ? "bg-[color-mix(in_srgb,var(--c2-amber)_14%,transparent)]"
                    : "hover:-translate-y-px hover:bg-[color-mix(in_srgb,var(--c2-harbor)_45%,transparent)]",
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