"use client";

import { useCallback, useEffect, useState } from "react";
import {
  type AppUrlState,
  type PersonDirectoryEntry,
  EMPTY_URL_STATE,
  mergeUrlState,
  parseUrlSearch,
  validateAppUrlState,
} from "@/lib/urlState";
import { commitUrlState, type UrlNavigation } from "@/lib/urlStateNavigation";

export type { UrlNavigation } from "@/lib/urlStateNavigation";

function readSearch(): string {
  if (typeof window === "undefined") return "";
  return window.location.search;
}

export function useUrlState(personDirectory: readonly PersonDirectoryEntry[]) {
  const readValidated = useCallback(() => {
    return validateAppUrlState(parseUrlSearch(readSearch()), personDirectory);
  }, [personDirectory]);

  const [state, setState] = useState<AppUrlState>(() => {
    if (typeof window === "undefined") return EMPTY_URL_STATE;
    return validateAppUrlState(parseUrlSearch(readSearch()));
  });

  useEffect(() => {
    setState(readValidated());
  }, [readValidated]);

  useEffect(() => {
    const onPop = () => setState(readValidated());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [readValidated]);

  const applyPatch = useCallback(
    (patch: Partial<AppUrlState>, nav: UrlNavigation) => {
      const current = validateAppUrlState(
        parseUrlSearch(readSearch()),
        personDirectory,
      );
      const next = mergeUrlState(current, patch);
      const validated = commitUrlState(next, nav);
      setState(validated);
      return validated;
    },
    [personDirectory],
  );

  const openPerson = useCallback(
    (personKey: string) => {
      const current = readValidated();
      const hadPerson = Boolean(current.p);
      applyPatch(
        { p: personKey, h: null, s: null },
        hadPerson ? "replace" : "push",
      );
    },
    [applyPatch, readValidated],
  );

  const closePerson = useCallback(() => {
    const mock = readValidated().mock;
    applyPatch({ ...EMPTY_URL_STATE, mock }, "push");
  }, [applyPatch, readValidated]);

  const openHistory = useCallback(
    (h: AppUrlState["h"] = "today") => {
      if (!readValidated().p) return;
      applyPatch({ h, s: null }, "replace");
    },
    [applyPatch, readValidated],
  );

  const closeHistory = useCallback(() => {
    if (!readValidated().p) return;
    applyPatch({ h: null, s: null }, "replace");
  }, [applyPatch, readValidated]);

  return {
    state,
    applyPatch,
    openPerson,
    closePerson,
    openHistory,
    closeHistory,
  };
}