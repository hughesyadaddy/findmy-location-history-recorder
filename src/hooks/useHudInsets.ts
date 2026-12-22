"use client";

import { useEffect, useState, type RefObject } from "react";

export type HudInsets = { top: number; bottom: number; left: number; right: number };

const EMPTY: HudInsets = { top: 0, bottom: 0, left: 0, right: 0 };

const REF_SYNC_MS = 280;

export function measureHudInsets(refs: {
  header?: RefObject<HTMLElement | null>;
  panel?: RefObject<HTMLElement | null>;
  sheet?: RefObject<HTMLElement | null>;
}): HudInsets {
  const top = refs.header?.current?.getBoundingClientRect().height ?? 0;
  const bottom = refs.sheet?.current?.getBoundingClientRect().height ?? 0;
  const panelRect = refs.panel?.current?.getBoundingClientRect();
  const left = panelRect ? panelRect.right : 0;
  return { top, bottom, left, right: 0 };
}

export function useHudInsets(refs: {
  header?: RefObject<HTMLElement | null>;
  panel?: RefObject<HTMLElement | null>;
  sheet?: RefObject<HTMLElement | null>;
  enabled: boolean;
}): HudInsets {
  const [insets, setInsets] = useState<HudInsets>(EMPTY);

  useEffect(() => {
    if (!refs.enabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- disable insets when HUD off
      setInsets(EMPTY);
      return;
    }

    const headerRef = refs.header;
    const panelRef = refs.panel;
    const sheetRef = refs.sheet;

    const measure = () => {
      setInsets(
        measureHudInsets({
          header: headerRef,
          panel: panelRef,
          sheet: sheetRef,
        }),
      );
    };

    const ro = new ResizeObserver(measure);

    const syncObservers = () => {
      ro.disconnect();
      measure();
      for (const r of [headerRef, panelRef, sheetRef]) {
        if (r?.current) ro.observe(r.current);
      }
    };

    syncObservers();
    const syncTimer = window.setInterval(syncObservers, REF_SYNC_MS);
    window.addEventListener("resize", measure);

    return () => {
      window.clearInterval(syncTimer);
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [refs.enabled, refs.header, refs.panel, refs.sheet]);

  return insets;
}