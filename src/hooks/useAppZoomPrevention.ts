"use client";

import { useEffect } from "react";

const MAP_CONTAINER_SELECTOR = ".maplibregl-map";

function isInsideMap(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest(MAP_CONTAINER_SELECTOR));
}

function isFormField(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("input, textarea, select"));
}

const NON_PASSIVE: AddEventListenerOptions = { passive: false };

/**
 * Prevents iOS Safari / trackpad from zooming the app chrome while leaving
 * MapLibre pinch-zoom intact inside `.maplibregl-map`.
 */
export function useAppZoomPrevention(): void {
  useEffect(() => {
    const blockGestureOutsideMap = (event: Event) => {
      if (!isInsideMap(event.target)) event.preventDefault();
    };

    let lastTouchEnd = 0;
    const onTouchEnd = (event: TouchEvent) => {
      if (isInsideMap(event.target) || isFormField(event.target)) return;
      const now = Date.now();
      if (now - lastTouchEnd < 300) event.preventDefault();
      lastTouchEnd = now;
    };

    const onWheel = (event: WheelEvent) => {
      if ((event.ctrlKey || event.metaKey) && !isInsideMap(event.target)) {
        event.preventDefault();
      }
    };

    document.addEventListener("gesturestart", blockGestureOutsideMap, NON_PASSIVE);
    document.addEventListener("gesturechange", blockGestureOutsideMap, NON_PASSIVE);
    document.addEventListener("gestureend", blockGestureOutsideMap, NON_PASSIVE);
    document.addEventListener("touchend", onTouchEnd, NON_PASSIVE);
    document.addEventListener("wheel", onWheel, NON_PASSIVE);

    return () => {
      document.removeEventListener("gesturestart", blockGestureOutsideMap);
      document.removeEventListener("gesturechange", blockGestureOutsideMap);
      document.removeEventListener("gestureend", blockGestureOutsideMap);
      document.removeEventListener("touchend", onTouchEnd);
      document.removeEventListener("wheel", onWheel);
    };
  }, []);
}

export { MAP_CONTAINER_SELECTOR, isInsideMap, isFormField };