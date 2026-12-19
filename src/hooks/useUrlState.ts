"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  DEFAULT_URL_STATE,
  parseUrlState,
  urlStateToSearchString,
} from "@/lib/url/state";
import type { UrlState } from "@/types/contracts";
import {
  notifyUrlChange,
  readLocationSearch,
  subscribeUrlChanges,
} from "./urlHistory";

function subscribeBoth(onStoreChange: () => void): () => void {
  const unsubCustom = subscribeUrlChanges(onStoreChange);
  if (typeof window === "undefined") {
    return unsubCustom;
  }
  const onPop = () => onStoreChange();
  window.addEventListener("popstate", onPop);
  return () => {
    unsubCustom();
    window.removeEventListener("popstate", onPop);
  };
}

function getUrlSearchSnapshot(): string {
  return readLocationSearch();
}

function getServerUrlSearchSnapshot(): string {
  return "";
}

export interface UseUrlStateResult {
  state: UrlState;
  /** Update URL via `history.pushState` (adds a history entry). */
  push: (next: UrlState) => void;
  /** Update URL via `history.replaceState` (no new history entry). */
  replace: (next: UrlState) => void;
}

function applyUrlState(
  next: UrlState,
  method: "push" | "replace",
): void {
  if (typeof window === "undefined") return;

  const search = urlStateToSearchString(next);
  const path = `${window.location.pathname}${search}${window.location.hash}`;
  const current =
    `${window.location.pathname}${window.location.search}${window.location.hash}`;

  if (path === current) {
    notifyUrlChange();
    return;
  }

  if (method === "push") {
    window.history.pushState(null, "", path);
  } else {
    window.history.replaceState(null, "", path);
  }
  notifyUrlChange();
}

/**
 * Hydration-safe URL state synced with `pushState` / `replaceState` and `popstate`.
 */
export function useUrlState(): UseUrlStateResult {
  const search = useSyncExternalStore(
    subscribeBoth,
    getUrlSearchSnapshot,
    getServerUrlSearchSnapshot,
  );

  const state =
  search.length > 0 ? parseUrlState(search) : { ...DEFAULT_URL_STATE };

  const push = useCallback((next: UrlState) => {
    applyUrlState(next, "push");
  }, []);

  const replace = useCallback((next: UrlState) => {
    applyUrlState(next, "replace");
  }, []);

  return { state, push, replace };
}