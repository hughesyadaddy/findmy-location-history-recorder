"use client";

import clsx from "clsx";
import { forwardRef, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  className?: string;
  phase?: "entering" | "active";
};

/** Desktop left sidebar — theme-aware frosted card. */
export const FloatingPanel = forwardRef<HTMLElement, Props>(
  function FloatingPanel({ children, className, phase = "active" }, ref) {
    return (
      <aside
        ref={ref}
        className={clsx(
          "c2-panel-surface c2-phase-panel pointer-events-auto relative z-[1000] flex max-h-[calc(100dvh-6.5rem)] w-[min(22rem,92vw)] min-w-0 flex-col overflow-hidden",
          className,
        )}
        data-phase={phase}
      >
        <div className="fmt-scroll min-h-0 flex-1 overflow-y-auto">{children}</div>
      </aside>
    );
  },
);