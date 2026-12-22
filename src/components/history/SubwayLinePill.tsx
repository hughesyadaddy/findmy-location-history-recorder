"use client";

import clsx from "clsx";
import type { SubwayLeg } from "@/types/contracts";

export type SubwayLineBulletProps = {
  lineId: string;
  colorHex: string;
  textColorHex: string;
  size?: "sm" | "md";
};

/** Official MTA-style circular route bullet. */
export function SubwayLineBullet({
  lineId,
  colorHex,
  textColorHex,
  size = "sm",
}: SubwayLineBulletProps) {
  const dim = size === "sm" ? "h-[18px] w-[18px] text-[10px]" : "h-5 w-5 text-[11px]";
  return (
    <span
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-bold leading-none",
        dim,
      )}
      style={{ backgroundColor: colorHex, color: textColorHex }}
      aria-hidden
    >
      {lineId}
    </span>
  );
}

function LegBullets({ leg }: { leg: SubwayLeg }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {leg.lines.map((line) => (
        <SubwayLineBullet
          key={line}
          lineId={line}
          colorHex={leg.colorHex}
          textColorHex={leg.textColorHex}
        />
      ))}
    </span>
  );
}

export type SubwayLinePillProps = {
  legs: SubwayLeg[];
  className?: string;
};

/** Renders one or more legs with arrows between (e.g. `7` → `E`). */
export function SubwayLinePillRow({ legs, className }: SubwayLinePillProps) {
  if (!legs.length) return null;
  return (
    <div
      className={clsx("flex flex-wrap items-center gap-1", className)}
      data-testid="subway-line-pill-row"
    >
      {legs.map((leg, i) => (
        <span key={`${leg.lines.join("-")}-${leg.fromStation}-${i}`} className="inline-flex items-center gap-1">
          {i > 0 ? (
            <span className="text-[10px] font-semibold text-[var(--c2-muted)]" aria-hidden>
              →
            </span>
          ) : null}
          <LegBullets leg={leg} />
        </span>
      ))}
    </div>
  );
}