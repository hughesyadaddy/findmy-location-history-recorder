"use client";

import clsx from "clsx";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

const SNAP = [0.22, 0.55, 0.92];

export function BottomSheet({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const [heightPct, setHeightPct] = useState(SNAP[1]);
  const dragRef = useRef<{ startY: number; startPct: number } | null>(null);

  const nearestSnap = useCallback((pct: number) => {
    return SNAP.reduce((best, s) =>
      Math.abs(s - pct) < Math.abs(best - pct) ? s : best,
    );
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    dragRef.current = { startY: e.clientY, startPct: heightPct };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const delta = dy / window.innerHeight;
    setHeightPct(
      Math.min(0.92, Math.max(0.18, dragRef.current.startPct + delta)),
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
      className={clsx(
        "pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col",
        className,
      )}
      style={{ height: `${heightPct * 100}vh` }}
    >
      <div
        className="pointer-events-auto flex min-h-0 flex-1 flex-col rounded-t-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl"
        role="dialog"
        aria-label="Panel"
      >
        <div
          className="flex cursor-grab touch-none justify-center py-2 active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="h-1 w-10 rounded-full bg-[var(--border)]" aria-hidden />
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </div>
    </div>
  );
}