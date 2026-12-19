"use client";

import clsx from "clsx";
import type { PlaceCategory } from "@/types/contracts";
import { categoryMetaFor } from "@/components/history/categoryMeta";

type Props = {
  category: PlaceCategory;
  label?: string;
  className?: string;
};

export function CategoryPill({ category, label, className }: Props) {
  const { Icon, label: defaultLabel } = categoryMetaFor(category);
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full border border-[var(--c2-border)] px-2 py-0.5 text-[0.65rem] font-semibold",
        "bg-[color-mix(in_srgb,var(--c2-sea-glass)_14%,var(--c2-harbor))] text-[var(--c2-paper)]",
        "[html[data-theme=dark]_&]:bg-[rgb(11_29_56/0.65)] [html[data-theme=dark]_&]:text-[var(--c2-lead)]",
        className,
      )}
    >
      <Icon
        className="h-3 w-3 shrink-0 text-[var(--c2-petrol)] [html[data-theme=dark]_&]:text-[var(--c2-sea-glass)]"
        aria-hidden
      />
      <span>{label ?? defaultLabel}</span>
    </span>
  );
}