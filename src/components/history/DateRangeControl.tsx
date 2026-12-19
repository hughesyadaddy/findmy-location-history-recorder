"use client";

import { format } from "date-fns";
import { useEffect, useId, useRef, useState } from "react";
import type { DateRangeControlProps, DateRangePreset, UrlState } from "@/types/contracts";

const PRESETS: { id: DateRangePreset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday-today", label: "Yesterday–Today" },
  { id: "7d-today", label: "7d–Today" },
  { id: "custom", label: "Custom" },
];

function todayLocal(): string {
  return format(new Date(), "yyyy-MM-dd");
}

export function DateRangeControl({ value, onChange }: DateRangeControlProps) {
  const popoverId = useId();
  const [customOpen, setCustomOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(value.from ?? todayLocal());
  const [draftTo, setDraftTo] = useState(value.to ?? todayLocal());
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!customOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setCustomOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [customOpen]);

  const pickPreset = (preset: DateRangePreset) => {
    if (preset === "custom") {
      setDraftFrom(value.from ?? todayLocal());
      setDraftTo(value.to ?? todayLocal());
      setCustomOpen(true);
      onChange({ ...value, range: "custom" });
      return;
    }
    setCustomOpen(false);
    const next: UrlState = { ...value, range: preset };
    delete next.from;
    delete next.to;
    onChange(next);
  };

  const applyCustom = () => {
    onChange({
      ...value,
      range: "custom",
      from: draftFrom,
      to: draftTo,
    });
    setCustomOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative px-2 py-1 sm:px-3 sm:py-2">
      <div className="c2-segmented flex w-full flex-nowrap justify-start gap-0.5 overflow-x-auto overscroll-x-contain [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:justify-center">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={value.range === p.id}
            className="min-h-[36px] shrink-0 whitespace-nowrap !px-2.5 !text-xs sm:!px-2.5"
            onClick={() => pickPreset(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      {customOpen ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Custom date range"
          className="absolute left-3 right-3 top-full z-10 mt-2 rounded-2xl border border-[var(--c2-border)] bg-[rgb(6_16_31/0.98)] p-4 shadow-xl sm:left-auto sm:right-3 sm:w-80"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--c2-muted)]">
            Custom range
          </p>
          <div className="mt-3 flex flex-col gap-2">
            <label className="text-xs text-[var(--c2-muted)]">
              Start
              <input
                type="datetime-local"
                className="c2-input mt-1 text-base"
                value={draftFrom.includes("T") ? draftFrom : `${draftFrom}T00:00`}
                onChange={(e) => setDraftFrom(e.target.value)}
              />
            </label>
            <label className="text-xs text-[var(--c2-muted)]">
              End
              <input
                type="datetime-local"
                className="c2-input mt-1 text-base"
                value={draftTo.includes("T") ? draftTo : `${draftTo}T23:59`}
                onChange={(e) => setDraftTo(e.target.value)}
              />
            </label>
          </div>
          <button type="button" className="c2-btn-petrol mt-3 w-full" onClick={applyCustom}>
            Apply
          </button>
        </div>
      ) : null}
    </div>
  );
}