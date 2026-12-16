"use client";

import { useEffect } from "react";

const MAP_ROOT_ID = "fmt-map-container";

function targetInMap(target: EventTarget | null): boolean {
  return (
    target instanceof Element && Boolean(target.closest(`#${MAP_ROOT_ID}`))
  );
}

/**
 * Blocks iOS page pinch-zoom outside the map; MapLibre keeps canvas gestures.
 */
export function MobileDocumentEffects() {
  useEffect(() => {
    const blockGesture = (e: Event) => {
      if (!targetInMap(e.target)) {
        e.preventDefault();
      }
    };

    const lastTap = { t: 0, x: 0, y: 0 };
    const onTouchEnd = (e: TouchEvent) => {
      if (targetInMap(e.target)) return;
      if (e.touches.length > 0) return;
      const touch = e.changedTouches[0];
      if (!touch) return;
      const now = Date.now();
      const dx = Math.abs(touch.clientX - lastTap.x);
      const dy = Math.abs(touch.clientY - lastTap.y);
      if (now - lastTap.t < 320 && dx < 28 && dy < 28) {
        e.preventDefault();
      }
      lastTap.t = now;
      lastTap.x = touch.clientX;
      lastTap.y = touch.clientY;
    };

    document.addEventListener("gesturestart", blockGesture, { passive: false });
    document.addEventListener("gesturechange", blockGesture, { passive: false });
    document.addEventListener("gestureend", blockGesture, { passive: false });
    document.addEventListener("touchend", onTouchEnd, { passive: false });

    return () => {
      document.removeEventListener("gesturestart", blockGesture);
      document.removeEventListener("gesturechange", blockGesture);
      document.removeEventListener("gestureend", blockGesture);
      document.removeEventListener("touchend", onTouchEnd);
    };
  }, []);

  return null;
}