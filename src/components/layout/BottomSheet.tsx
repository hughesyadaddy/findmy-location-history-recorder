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

const SNAP = [0.2, 0.46, 0.9];

export type BottomSheetHandle = {
  /** Raise sheet so timeline rows are visible (e.g. map → panel selection). */
  expandForTimeline: () => void;
};

export const BottomSheet = forwardRef<BottomSheetHandle, { children: ReactNode }>(
  function BottomSheet({ children }, ref) {
    const [heightPct, setHeightPct] = useState(SNAP[1]);
    const dragRef = useRef<{ startY: number; startPct: number } | null>(null);

    const nearestSnap = useCallback((pct: number) => {
      return SNAP.reduce((best, s) =>
        Math.abs(s - pct) < Math.abs(best - pct) ? s : best,
      );
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        expandForTimeline: () => setHeightPct(SNAP[2]),
      }),
      [],
    );

    const onPointerDown = (e: React.PointerEvent) => {
      dragRef.current = { startY: e.clientY, startPct: heightPct };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: React.PointerEvent) => {
      if (!dragRef.current) return;
      const dy = dragRef.current.startY - e.clientY;
      const delta = dy / window.innerHeight;
      setHeightPct(
        Math.min(
          SNAP[2],
          Math.max(SNAP[0] - 0.04, dragRef.current.startPct + delta),
        ),
      );
    };

    const onPointerUp = () => {
      if (!dragRef.current) return;
      setHeightPct((h) => nearestSnap(h));
      dragRef.current = null;
    };

    useEffect(() => {
      const onResize = () => setHeightPct((h) => nearestSnap(h));
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }, [nearestSnap]);

    return (
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-20"
        style={{ height: `${heightPct * 100}dvh` }}
      >
        <div
          className="pointer-events-auto flex h-full min-h-0 flex-col rounded-t-[1.35rem] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-panel)]"
          role="dialog"
          aria-label="Panel"
        >
          <div
            className="flex shrink-0 cursor-grab touch-none justify-center py-3 active:cursor-grabbing"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <div
              className="h-1.5 w-12 rounded-full bg-[var(--border)]"
              aria-hidden
            />
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
        </div>
      </div>
    );
  },
);