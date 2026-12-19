"use client";

import clsx from "clsx";
import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  className?: string;
};

/** Desktop left sidebar — gradient card with hairline border and blur. */
export function FloatingPanel({ children, className }: Props) {
  return (
    <aside
      className={clsx(
        "pointer-events-auto relative z-[1000] flex max-h-[calc(100dvh-6.5rem)] w-[min(22rem,92vw)] min-w-0 flex-col overflow-hidden rounded-[30px] border border-[var(--c2-border)] bg-[linear-gradient(180deg,rgb(21_59_103/0.48),rgb(6_16_31/0.38))] shadow-[0_16px_48px_rgb(3_10_24/0.45)] backdrop-blur-xl",
        className,
      )}
    >
      <div className="fmt-scroll min-h-0 flex-1 overflow-y-auto">{children}</div>
    </aside>
  );
}