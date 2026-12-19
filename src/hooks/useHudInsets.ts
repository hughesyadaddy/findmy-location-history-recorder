"use client";

import { useEffect, useState, type RefObject } from "react";

export type HudInsets = { top: number; bottom: number; left: number; right: number };

const EMPTY: HudInsets = { top: 0, bottom: 0, left: 0, right: 0 };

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

    const measure = () => {
      const top =
        refs.header?.current?.getBoundingClientRect().height ?? 0;
      const bottom = refs.sheet?.current?.getBoundingClientRect().height ?? 0;
      const left = refs.panel?.current?.getBoundingClientRect().width ?? 0;
      setInsets({ top, bottom, left, right: 0 });
    };

    measure();
    const ro = new ResizeObserver(measure);
    for (const r of [refs.header, refs.panel, refs.sheet]) {
      if (r?.current) ro.observe(r.current);
    }
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [refs.enabled, refs.header, refs.panel, refs.sheet]);

  return insets;
}