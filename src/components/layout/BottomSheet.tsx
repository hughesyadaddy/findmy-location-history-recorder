"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import clsx from "clsx";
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

export const BOTTOM_SHEET_SCROLL_PADDING_CLASS =
  "pb-[max(1rem,env(safe-area-inset-bottom))]";

export const BottomSheet = forwardRef<BottomSheetHandle, BottomSheetProps>(
  function BottomSheet(
    { children, barPeek, barPeekContent, onHeightChange, sheetRef },
    ref,
  ) {
    const viewportH = useRef(800);
    const safeBottom = useRef(0);
    const [snap, setSnapState] = useState<SheetSnap>("half");
    const [heightPx, setHeightPx] = useState(400);
    const [dragging, setDragging] = useState(false);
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
        setDragging(true);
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
        setDragging(false);
        const next = nearestSnap(
          heightRef.current,
          viewportH.current,
          safeBottom.current,
        );
        applySnap(next);
        dragRef.current = null;
      },
      onPointerCancel: () => {
        setDragging(false);
        dragRef.current = null;
      },
    };

    const onHandleClick = () => {
      if (draggedRef.current) return;
      applySnap(toggleHandleTap(snapRef.current));
    };

    const expanded = isSheetExpanded(snap);
    const peekLine =
      barPeekContent ??
      (barPeek?.trim() ? (
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--c2-sea-glass)]">
          {barPeek}
        </span>
      ) : null);

    return (
      <div
        ref={sheetRef}
        className={clsx(
          "pointer-events-none fixed inset-x-0 bottom-0 z-[1000] c2-sheet-motion",
          !dragging && "transition-[height] duration-[220ms] ease-[cubic-bezier(0.32,0.72,0,1)]",
        )}
        style={{ height: `${heightPx}px` }}
        data-sheet-snap={sheetSnapDataAttr(snap)}
        data-sheet-height-px={Math.round(heightPx)}
        data-sheet-peek={barPeek?.trim() || ""}
        data-testid="bottom-sheet"
      >
        <div
          className="pointer-events-auto flex h-full min-h-0 flex-col rounded-t-[1.35rem] border border-[var(--c2-border)] bg-[var(--c2-panel-strong)] shadow-[0_-12px_40px_color-mix(in_srgb,var(--c2-shade)_50%,transparent)] backdrop-blur-[16px]"
          role="dialog"
          aria-label="Panel"
        >
          <div
            className="flex min-h-[44px] shrink-0 items-center gap-2 px-3 py-1"
            data-sheet-header
          >
            <button
              type="button"
              className="flex min-h-[44px] min-w-0 flex-1 cursor-grab touch-none items-center gap-2 active:cursor-grabbing"
              style={{ touchAction: "none" }}
              aria-label="Drag to resize panel"
              onClick={onHandleClick}
              {...dragHandlers}
            >
              <span
                className="mx-auto h-1.5 w-10 shrink-0 rounded-full bg-[var(--c2-border-strong)] sm:mx-0"
                aria-hidden
                data-sheet-drag-pill
              />
              {snap === "bar" ? (
                <span
                  className="flex min-w-0 flex-1 items-center gap-2"
                  data-sheet-peek-line
                >
                  {peekLine}
                </span>
              ) : (
                <span className="min-w-0 flex-1 sm:hidden" aria-hidden />
              )}
            </button>
            <button
              type="button"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[var(--c2-border)] text-sm font-semibold text-[var(--c2-lead)]"
              aria-expanded={expanded}
              aria-label={expanded ? "Minimize panel" : "Expand panel"}
              data-sheet-chevron
              onClick={() => applySnap(expanded ? "bar" : "half")}
            >
              {expanded ? "▾" : "▴"}
            </button>
          </div>
          <div
            className={clsx(
              "c2-phase-panel min-h-0 flex-1 overflow-y-auto overscroll-contain",
              BOTTOM_SHEET_SCROLL_PADDING_CLASS,
              expanded ? "" : "hidden",
            )}
            data-phase="active"
            data-sheet-scroll
            aria-hidden={!expanded}
          >
            {children}
          </div>
        </div>
      </div>
    );
  },
);