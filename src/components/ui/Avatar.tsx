"use client";

import clsx from "clsx";
import { faceDataUrl } from "@/lib/format";
import { initialsFromName } from "@/lib/mock/avatar";

export function Avatar({
  name,
  face,
  size = 40,
  className,
}: {
  name: string;
  face?: string;
  size?: number;
  className?: string;
}) {
  const src = faceDataUrl(face);
  const style = { width: size, height: size };

  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className={clsx(
          "rounded-full object-cover ring-2 ring-[var(--surface)] shadow-sm",
          className,
        )}
        style={style}
      />
    );
  }

  return (
    <div
      className={clsx(
        "flex items-center justify-center rounded-full bg-[var(--accent-muted)] font-semibold text-[var(--accent-fg)] ring-2 ring-[var(--surface)]",
        className,
      )}
      style={style}
      aria-hidden
    >
      <span style={{ fontSize: size * 0.34 }}>{initialsFromName(name)}</span>
    </div>
  );
}