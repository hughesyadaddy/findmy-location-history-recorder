"use client";

import { useCallback, useEffect, useState } from "react";
import {
  activeIndexAfterQueryChange,
  nextKeyboardIndex,
} from "./keyboardNavigation";

export interface UseKeyboardSearchOptions<T> {
  items: T[];
  /** Resets highlight when the search query changes. */
  query: string;
  onSelect: (item: T, index: number) => void;
  onClose?: () => void;
  /** When true, keyboard handling is active (e.g. search field focused). */
  enabled?: boolean;
}

export interface UseKeyboardSearchResult {
  activeIndex: number;
  setActiveIndex: (index: number) => void;
  resetActiveIndex: () => void;
}

/**
 * Arrow Up/Down (wrapping), Enter to select, Escape to close/clear highlight.
 * Resets active index when `items` length changes from filtering.
 */
export function useKeyboardSearch<T>({
  items,
  query,
  onSelect,
  onClose,
  enabled = true,
}: UseKeyboardSearchOptions<T>): UseKeyboardSearchResult {
  const [activeIndex, setActiveIndex] = useState(() =>
    activeIndexAfterQueryChange(items.length),
  );
  const [prevQuery, setPrevQuery] = useState(query);

  if (query !== prevQuery) {
    setPrevQuery(query);
    setActiveIndex(activeIndexAfterQueryChange(items.length));
  }

  const resetActiveIndex = useCallback(() => {
    setActiveIndex(activeIndexAfterQueryChange(items.length));
  }, [items.length]);

  const clampedIndex =
    activeIndex >= items.length
      ? activeIndexAfterQueryChange(items.length)
      : activeIndex;

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (items.length === 0 && event.key !== "Escape") return;

      switch (event.key) {
        case "ArrowDown": {
          event.preventDefault();
          setActiveIndex((idx) =>
            nextKeyboardIndex(idx < 0 ? -1 : idx, "down", items.length),
          );
          break;
        }
        case "ArrowUp": {
          event.preventDefault();
          setActiveIndex((idx) =>
            nextKeyboardIndex(idx < 0 ? 0 : idx, "up", items.length),
          );
          break;
        }
        case "Enter": {
          if (clampedIndex >= 0 && clampedIndex < items.length) {
            event.preventDefault();
            onSelect(items[clampedIndex]!, clampedIndex);
          }
          break;
        }
        case "Escape": {
          event.preventDefault();
          setActiveIndex(-1);
          onClose?.();
          break;
        }
        default:
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clampedIndex, enabled, items, onClose, onSelect]);

  return {
    activeIndex: clampedIndex,
    setActiveIndex,
    resetActiveIndex,
  };
}