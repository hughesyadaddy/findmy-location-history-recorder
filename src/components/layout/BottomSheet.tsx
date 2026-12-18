"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  isExpanded,
  nearestSnap,
  readStoredSnap,
  snapToHeightPx,
  storeSnap,
  toggleHandleTap,
  type SheetSnap,
} from "@/lib/layout/bottomSheetSnap";

export type BottomSheetHandle = {
  expandForTimeline: () => void;
  minimize: () => void;
  expandToHalf: () => void;
  getSnap: () => SheetSnap;
};

type Props = {
  children: ReactNode;
  title: string;
  /** Shown under the title when minimized (e.g. selected history row). */
  minimizedPeek?: string | null;
  mock?: boolean;
  onFitAll?: () => void;
  onHeightChange?: (heightPx: number, snap: SheetSnap) => void;
};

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

export const BottomSheet = forwardRef<BottomSheetHandle, Props>(
  function BottomSheet(
    { children, title, minimizedPeek, mock, onFitAll, onHeightChange },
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

    const applySnap = useCallback((next: SheetSnap, persist = true) => {
      viewportH.current = window.innerHeight;
      safeBottom.current = readSafeAreaBottom();
      const h = snapToHeightPx(next, viewportH.current, safeBottom.current);
      setSnapState(next);
      setHeightPx(h);
      heightRef.current = h;
      snapRef.current = next;
      if (persist) storeSnap(next);
      notifyHeight(h, next);
    }, [notifyHeight]);

    useImperativeHandle(
      ref,
      () => ({
        expandForTimeline: () => applySnap("half"),
        minimize: () => applySnap("minimized"),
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
      // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only session restore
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

    const bindDrag = () => ({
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
        const minH = snapToHeightPx(
          "minimized",
          viewportH.current,
          safeBottom.current,
        );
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
    });

    const dragProps = bindDrag();

    const onHandleClick = () => {
      if (draggedRef.current) return;
      applySnap(toggleHandleTap(snapRef.current));
    };

    const expanded = isExpanded(snap);

    return (
      <div
        className="fmt-mobile-ui pointer-events-none fixed inset-x-0 bottom-0 z-20"
        style={{ height: `${heightPx}px` }}
        data-sheet-snap={snap}
        data-sheet-height-px={Math.round(heightPx)}
        data-sheet-peek={minimizedPeek?.trim() || ""}
      >
        <div
          className="pointer-events-auto flex h-full min-h-0 flex-col rounded-t-[1.35rem] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-panel)]"
          role="dialog"
          aria-label="Panel"
        >
          <div className="fmt-sheet-chrome shrink-0">
            <button
              type="button"
              className="flex w-full cursor-grab touch-none justify-center py-2 active:cursor-grabbing"
              aria-label="Drag to resize panel"
              onClick={onHandleClick}
              {...dragProps}
            >
              <span
                className="h-1.5 w-12 rounded-full bg-[var(--border)]"
                aria-hidden
              />
            </button>
            <div className="flex items-center gap-2 px-3 pb-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold tracking-tight">
                  {title}
                </p>
                {snap === "minimized" && minimizedPeek?.trim() ? (
                  <p
                    className="truncate text-xs font-medium text-[var(--accent)]"
                    data-sheet-peek-line
                  >
                    {minimizedPeek}
                  </p>
                ) : null}
              </div>
              {mock && (
                <span className="shrink-0 rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                  Mock
                </span>
              )}
              {onFitAll && (
                <button
                  type="button"
                  className="fmt-secondary-btn shrink-0 text-[11px]"
                  onClick={onFitAll}
                >
                  Fit all
                </button>
              )}
              <button
                type="button"
                className="fmt-icon-btn shrink-0"
                aria-expanded={expanded}
                aria-label={expanded ? "Minimize panel" : "Expand panel"}
                onClick={() => applySnap(expanded ? "minimized" : "half")}
              >
                {expanded ? "▾" : "▴"}
              </button>
            </div>
          </div>
          <div
            className={`min-h-0 flex-1 overflow-hidden ${expanded ? "" : "hidden"}`}
            aria-hidden={!expanded}
          >
            {children}
          </div>
        </div>
      </div>
    );
  },
);