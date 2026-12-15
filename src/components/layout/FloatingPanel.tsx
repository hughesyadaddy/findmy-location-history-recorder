"use client";

import clsx from "clsx";
import type { ReactNode } from "react";

export function FloatingPanel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <aside
      className={clsx(
        "fmt-floating-panel pointer-events-auto flex flex-col overflow-hidden",
        className,
      )}
    >
      {children}
    </aside>
  );
}