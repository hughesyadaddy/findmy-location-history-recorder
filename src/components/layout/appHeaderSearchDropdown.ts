/** Shared classes for the header people-search listbox (nav-anchored on mobile). */
export const HEADER_SEARCH_DROPDOWN_BASE_CLASS =
  "absolute z-20 max-h-[55dvh] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--c2-border)] bg-[var(--c2-panel-strong)] p-1 shadow-xl backdrop-blur-xl sm:max-h-64";

/** Below sm: span the glass nav bar with a small horizontal inset. */
export const HEADER_SEARCH_DROPDOWN_MOBILE_ANCHOR_CLASS =
  "max-sm:left-1.5 max-sm:right-1.5 max-sm:top-[calc(100%+0.35rem)]";