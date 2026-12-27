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
  const text = label?.trim() || defaultLabel;
  return (
    <span className={clsx("fmt-category-pill", className)}>
      <Icon className="fmt-category-pill-icon" aria-hidden />
      <span>{text}</span>
    </span>
  );
}
