"use client";

import { Avatar } from "@/components/ui/Avatar";
import type { RecorderLocation } from "@/lib/api/types";
import { displayName } from "@/lib/api/types";
import { formatRelativeTime } from "@/lib/format";

export function ProfileCard({
  person,
  onShowHistory,
  onClose,
}: {
  person: RecorderLocation;
  onShowHistory: () => void;
  onClose: () => void;
}) {
  const name = displayName(person);
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] p-4 shadow-lg">
      <div className="flex items-start gap-3">
        <Avatar name={name} face={person.face} size={56} />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{name}</h2>
          <p className="text-sm text-[var(--muted)]">
            Updated {formatRelativeTime(person.tst)}
          </p>
          {person.batt !== undefined && (
            <p className="text-sm text-[var(--muted)]">Battery {person.batt}%</p>
          )}
          {person.addr && (
            <p className="mt-1 text-sm text-[var(--muted)]">{person.addr}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-2 py-1 text-sm text-[var(--muted)] hover:bg-[var(--surface)]"
          aria-label="Close profile"
        >
          ✕
        </button>
      </div>
      <button
        type="button"
        onClick={onShowHistory}
        className="mt-4 w-full rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-medium text-[var(--accent-on)]"
      >
        View history
      </button>
    </div>
  );
}