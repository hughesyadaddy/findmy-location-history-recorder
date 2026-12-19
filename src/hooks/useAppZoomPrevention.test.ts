// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useAppZoomPrevention, isInsideMap } from "./useAppZoomPrevention";

describe("isInsideMap", () => {
  it("detects elements inside the MapLibre container", () => {
    const map = document.createElement("div");
    map.className = "maplibregl-map";
    const canvas = document.createElement("canvas");
    canvas.className = "maplibregl-canvas";
    map.appendChild(canvas);
    document.body.appendChild(map);
    expect(isInsideMap(canvas)).toBe(true);
    document.body.removeChild(map);
  });
});

describe("useAppZoomPrevention", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  function mapTarget(): HTMLElement {
    const map = document.createElement("div");
    map.className = "maplibregl-map";
    document.body.appendChild(map);
    return map;
  }

  function chromeTarget(): HTMLElement {
    const el = document.createElement("div");
    document.body.appendChild(el);
    return el;
  }

  it("prevents gesture events outside the map", () => {
    renderHook(() => useAppZoomPrevention());
    const outside = chromeTarget();
    for (const type of ["gesturestart", "gesturechange", "gestureend"] as const) {
      const event = new Event(type, { cancelable: true });
      Object.defineProperty(event, "target", { value: outside });
      document.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
  });

  it("allows gesture events inside the map", () => {
    renderHook(() => useAppZoomPrevention());
    const inside = mapTarget();
    for (const type of ["gesturestart", "gesturechange", "gestureend"] as const) {
      const event = new Event(type, { cancelable: true });
      Object.defineProperty(event, "target", { value: inside });
      document.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
  });

  it("prevents double-tap outside map and inputs", () => {
    renderHook(() => useAppZoomPrevention());
    const outside = chromeTarget();

    const first = new TouchEvent("touchend", { cancelable: true });
    Object.defineProperty(first, "target", { value: outside });
    document.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(false);

    vi.advanceTimersByTime(200);
    const second = new TouchEvent("touchend", { cancelable: true });
    Object.defineProperty(second, "target", { value: outside });
    document.dispatchEvent(second);
    expect(second.defaultPrevented).toBe(true);
  });

  it("allows double-tap inside the map", () => {
    renderHook(() => useAppZoomPrevention());
    const inside = mapTarget();

    for (let i = 0; i < 2; i++) {
      vi.advanceTimersByTime(100);
      const event = new TouchEvent("touchend", { cancelable: true });
      Object.defineProperty(event, "target", { value: inside });
      document.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
  });

  it("prevents ctrl+wheel outside the map", () => {
    const addSpy = vi.spyOn(document, "addEventListener");
    renderHook(() => useAppZoomPrevention());
    const wheelCall = addSpy.mock.calls.find((c) => c[0] === "wheel");
    expect(wheelCall).toBeTruthy();
    const onWheel = wheelCall![1] as (event: WheelEvent) => void;
    const outside = chromeTarget();
    const preventDefault = vi.fn();
    onWheel({
      target: outside,
      ctrlKey: true,
      metaKey: false,
      preventDefault,
    } as unknown as WheelEvent);
    expect(preventDefault).toHaveBeenCalled();
    addSpy.mockRestore();
  });

  it("allows ctrl+wheel inside the map", () => {
    const addSpy = vi.spyOn(document, "addEventListener");
    renderHook(() => useAppZoomPrevention());
    const wheelCall = addSpy.mock.calls.find((c) => c[0] === "wheel");
    const onWheel = wheelCall![1] as (event: WheelEvent) => void;
    const inside = mapTarget();
    const preventDefault = vi.fn();
    onWheel({
      target: inside,
      ctrlKey: true,
      metaKey: false,
      preventDefault,
    } as unknown as WheelEvent);
    expect(preventDefault).not.toHaveBeenCalled();
    addSpy.mockRestore();
  });
});