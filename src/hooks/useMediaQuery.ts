"use client";

import { useCallback, useSyncExternalStore } from "react";

const MOBILE_MEDIA_QUERY = "(max-width: 767px)";

function getMatchMedia(query: string): MediaQueryList | null {
  if (typeof window === "undefined") return null;
  return window.matchMedia(query);
}

/**
 * Hydration-safe media query hook (server snapshot is always `false`).
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const mq = getMatchMedia(query);
      if (!mq) return () => {};
      mq.addEventListener("change", onStoreChange);
      return () => mq.removeEventListener("change", onStoreChange);
    },
    [query],
  );

  const getSnapshot = useCallback(() => {
    const mq = getMatchMedia(query);
    return mq?.matches ?? false;
  }, [query]);

  const getServerSnapshot = useCallback(() => false, []);

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_MEDIA_QUERY);
}