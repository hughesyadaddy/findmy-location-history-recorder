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
    <article className="fmt-profile-card">
      <div className="flex gap-3">
        <Avatar name={name} face={person.face} size={64} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h2 className="truncate text-lg font-semibold tracking-tight">
              {name}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="fmt-icon-btn shrink-0"
              aria-label="Close"
            >
              ✕
            </button>
          </div>
          <p className="mt-0.5 text-sm text-[var(--muted)]">
            {formatRelativeTime(person.tst)}
          </p>
          {person.batt !== undefined && (
            <p className="mt-1 text-sm">
              <span className="text-[var(--muted)]">Battery</span>{" "}
              <span className="font-medium">{person.batt}%</span>
            </p>
          )}
          {person.addr && (
            <p className="mt-1 line-clamp-2 text-sm leading-snug text-[var(--muted)]">
              {person.addr}
            </p>
          )}
        </div>
      </div>
      <button type="button" onClick={onShowHistory} className="fmt-primary-btn mt-4 w-full">
        View history
      </button>
    </article>
  );
}