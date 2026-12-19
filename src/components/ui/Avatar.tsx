"use client";

import clsx from "clsx";
import { faceDataUrl, initialsFromName, isLocationLive } from "./avatarUtils";

type Props = {
  name: string;
  face?: string | null;
  size?: number;
  className?: string;
  /** Last fix unix seconds — drives live status ring. */
  lastTst?: number | null;
};

export function Avatar({ name, face, size = 40, className, lastTst }: Props) {
  const src = faceDataUrl(face);
  const live = isLocationLive(lastTst);
  const style = { width: size, height: size };
  const ringClass = live
    ? "ring-2 ring-[var(--c2-green-ink)] ring-offset-2 ring-offset-[var(--c2-abyss)]"
    : "ring-2 ring-[var(--c2-border)] ring-offset-1 ring-offset-[var(--c2-abyss)]";

  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className={clsx("rounded-full object-cover shadow-sm", ringClass, className)}
        style={style}
      />
    );
  }

  return (
    <div
      className={clsx(
        "c2-display flex items-center justify-center rounded-full bg-[rgb(43_212_200/0.22)] text-[var(--c2-sea-glass)]",
        ringClass,
        className,
      )}
      style={style}
      aria-hidden
    >
      <span style={{ fontSize: size * 0.34 }}>{initialsFromName(name)}</span>
    </div>
  );
}