"use client";

import { Crosshair, ChevronLeft } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { EyebrowPill } from "@/components/ui/EyebrowPill";
import { formatRelativeTime } from "@/components/ui/avatarUtils";
import type { ProfileCardProps } from "@/types/contracts";

export type ProfileCardExtras = ProfileCardProps & {
  hotspotCount?: number;
  onRecenter?: () => void;
};

export function ProfileCard({
  person,
  place,
  onClose,
  hotspotCount,
  onRecenter,
}: ProfileCardExtras) {
  const placeLine =
    place?.name?.trim() ||
    place?.address?.trim() ||
    person.last?.addr ||
    person.last?.locality ||
    "Unknown place";

  return (
    <div className="c2-card m-3 !rounded-[30px] !p-4">
      <div className="flex items-start gap-3">
        <button
          type="button"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--c2-border)] px-2 py-1 text-xs font-semibold text-[var(--c2-muted)]"
          onClick={onClose}
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
          Overview
        </button>
        <div className="min-w-0 flex-1" />
        {onRecenter ? (
          <button
            type="button"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--c2-border)] px-2 py-1 text-xs font-semibold text-[var(--c2-lead)]"
            aria-label="Recenter map on person"
            onClick={onRecenter}
          >
            <Crosshair className="h-3.5 w-3.5 text-[var(--c2-sea-glass)]" aria-hidden />
            Recenter
          </button>
        ) : null}
      </div>

      <div className="mt-3 flex items-center gap-3">
        <Avatar
          name={person.displayName}
          face={person.face}
          size={52}
          lastTst={person.last?.tst}
        />
        <div className="min-w-0 flex-1">
          <h2 className="c2-display truncate text-lg text-[var(--c2-paper)]">
            {person.displayName}
          </h2>
          <p className="text-sm text-[var(--c2-muted)]">
            {formatRelativeTime(person.last?.tst)}
          </p>
          <p className="truncate text-xs text-[var(--c2-lead)]">{placeLine}</p>
        </div>
      </div>

      {hotspotCount !== undefined && hotspotCount > 0 ? (
        <div className="mt-3">
          <EyebrowPill>{hotspotCount} hotspots / 30d</EyebrowPill>
        </div>
      ) : null}
    </div>
  );
}