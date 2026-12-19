"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { BottomSheetHandle, BottomSheetProps, SheetSnap } from "@/types/contracts";
import {
  isSheetExpanded,
  nearestSnap,
  readStoredSnap,
  sheetSnapDataAttr,
  snapToHeightPx,
  storeSnap,
  toggleHandleTap,
} from "./sheetSnap";

function readSafeAreaBottom(): number {
  if (typeof window === "undefined") return 0;
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;bottom:0;height:env(safe-area-inset-bottom,0px);pointer-events:none;visibility:hidden;";
  document.body.appendChild(probe);
  const h = probe.offsetHeight;
  probe.remove();
  return h;
}

export const BottomSheet = forwardRef<BottomSheetHandle, BottomSheetProps>(
  function BottomSheet(
    { children, title, barPeek, mock, onFitAll, onHeightChange },
    ref,
  ) {
    const viewportH = useRef(800);
    const safeBottom = useRef(0);
    const [snap, setSnapState] = useState<SheetSnap>("half");
    const [heightPx, setHeightPx] = useState(400);
    const heightRef = useRef(heightPx);
    const snapRef = useRef(snap);
    const dragRef = useRef<{ startY: number; startHeight: number } | null>(null);
    const draggedRef = useRef(false);
    const onHeightChangeRef = useRef(onHeightChange);
    onHeightChangeRef.current = onHeightChange;

    snapRef.current = snap;
    heightRef.current = heightPx;

    const notifyHeight = useCallback((h: number, s: SheetSnap) => {
      onHeightChangeRef.current?.(h, s);
    }, []);

    const applySnap = useCallback(
      (next: SheetSnap, persist = true) => {
        viewportH.current = window.innerHeight;
        safeBottom.current = readSafeAreaBottom();
        const h = snapToHeightPx(next, viewportH.current, safeBottom.current);
        setSnapState(next);
        setHeightPx(h);
        heightRef.current = h;
        snapRef.current = next;
        if (persist) storeSnap(next);
        notifyHeight(h, next);
      },
      [notifyHeight],
    );

    useImperativeHandle(
      ref,
      () => ({
        expandForTimeline: () => applySnap("half"),
        minimizeToBar: () => applySnap("bar"),
        expandToHalf: () => applySnap("half"),
        getSnap: () => snapRef.current,
      }),
      [applySnap],
    );

    useEffect(() => {
      viewportH.current = window.innerHeight;
      safeBottom.current = readSafeAreaBottom();
      const stored = readStoredSnap() ?? "half";
      const h = snapToHeightPx(stored, viewportH.current, safeBottom.current);
      setSnapState(stored);
      setHeightPx(h);
      heightRef.current = h;
      snapRef.current = stored;
      notifyHeight(h, stored);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- mount restore only
    }, []);

    useEffect(() => {
      const onResize = () => {
        viewportH.current = window.innerHeight;
        safeBottom.current = readSafeAreaBottom();
        const h = snapToHeightPx(
          snapRef.current,
          viewportH.current,
          safeBottom.current,
        );
        setHeightPx(h);
        heightRef.current = h;
        notifyHeight(h, snapRef.current);
      };
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }, [notifyHeight]);

    const dragHandlers = {
      onPointerDown: (e: React.PointerEvent) => {
        draggedRef.current = false;
        dragRef.current = { startY: e.clientY, startHeight: heightRef.current };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (!dragRef.current) return;
        const dy = dragRef.current.startY - e.clientY;
        if (Math.abs(dy) > 6) draggedRef.current = true;
        const maxH = viewportH.current * 0.92;
        const minH = snapToHeightPx("bar", viewportH.current, safeBottom.current);
        const next = Math.min(
          maxH,
          Math.max(minH, dragRef.current.startHeight + dy),
        );
        heightRef.current = next;
        setHeightPx(next);
        notifyHeight(next, snapRef.current);
      },
      onPointerUp: () => {
        if (!dragRef.current) return;
        const next = nearestSnap(
          heightRef.current,
          viewportH.current,
          safeBottom.current,
        );
        applySnap(next);
        dragRef.current = null;
      },
      onPointerCancel: () => {
        dragRef.current = null;
      },
    };

    const onHandleClick = () => {
      if (draggedRef.current) return;
      applySnap(toggleHandleTap(snapRef.current));
    };

    const expanded = isSheetExpanded(snap);

    return (
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[1000]"
        style={{ height: `${heightPx}px` }}
        data-sheet-snap={sheetSnapDataAttr(snap)}
        data-sheet-height-px={Math.round(heightPx)}
        data-sheet-peek={barPeek?.trim() || ""}
      >
        <div
          className="pointer-events-auto flex h-full min-h-0 flex-col rounded-t-[1.35rem] border border-[var(--c2-border)] bg-[linear-gradient(180deg,rgb(17_38_74/0.92),rgb(6_16_31/0.96))] shadow-[0_-12px_40px_rgb(3_10_24/0.5)]"
          role="dialog"
          aria-label="Panel"
        >
          <div className="shrink-0">
            <button
              type="button"
              className="flex w-full cursor-grab touch-none justify-center py-2 active:cursor-grabbing"
              style={{ touchAction: "none" }}
              aria-label="Drag to resize panel"
              onClick={onHandleClick}
              {...dragHandlers}
            >
              <span
                className="h-1.5 w-12 rounded-full bg-[var(--c2-border-strong)]"
                aria-hidden
              />
            </button>
            <div className="flex items-center gap-2 px-3 pb-2">
              <div className="min-w-0 flex-1">
                <p className="c2-display truncate text-sm text-[var(--c2-paper)]">
                  {title}
                </p>
                {snap === "bar" && barPeek?.trim() ? (
                  <p
                    className="truncate text-xs font-medium text-[var(--c2-sea-glass)]"
                    data-sheet-peek-line
                  >
                    {barPeek}
                  </p>
                ) : null}
              </div>
              {mock ? (
                <span className="shrink-0 rounded-full bg-[rgb(255_185_56/0.2)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--c2-amber)]">
                  Mock
                </span>
              ) : null}
              {onFitAll ? (
                <button
                  type="button"
                  className="shrink-0 rounded-lg border border-[var(--c2-border)] px-2 py-1 text-[11px] font-semibold text-[var(--c2-lead)]"
                  onClick={onFitAll}
                >
                  Fit all
                </button>
              ) : null}
              <button
                type="button"
                className="shrink-0 rounded-lg border border-[var(--c2-border)] px-2 py-1 text-[11px] font-semibold text-[var(--c2-lead)]"
                aria-expanded={expanded}
                aria-label={expanded ? "Minimize panel" : "Expand panel"}
                onClick={() => applySnap(expanded ? "bar" : "half")}
              >
                {expanded ? "▾" : "▴"}
              </button>
            </div>
          </div>
          <div
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${expanded ? "" : "hidden"}`}
            aria-hidden={!expanded}
          >
            {children}
          </div>
        </div>
      </div>
    );
  },
);