"use client";

import clsx from "clsx";
import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  className?: string;
};

/** 30px sea-glass outlined pill (Sea Trials eyebrow). */
export function EyebrowPill({ children, className }: Props) {
  return (
    <span
      className={clsx(
        "inline-flex h-[30px] items-center gap-1.5 rounded-full border border-[rgb(43_212_200/0.45)] bg-[rgb(43_212_200/0.12)] px-3 text-[0.65rem] font-bold uppercase tracking-[0.08em] text-[var(--c2-sea-glass)]",
        className,
      )}
    >
      {children}
    </span>
  );
}