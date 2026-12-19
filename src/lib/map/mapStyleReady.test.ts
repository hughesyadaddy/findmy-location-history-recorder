import { describe, expect, it, vi } from "vitest";
import {
  captureMapCamera,
  restoreMapCamera,
  whenStyleReady,
} from "@/lib/map/mapStyleReady";

describe("map style rehydration helpers", () => {
  it("captures and restores viewport without fitting bounds", () => {
    const jumpTo = vi.fn();
    const map = {
      getCenter: () => ({ lng: -122.33, lat: 47.61 }),
      getZoom: () => 13.25,
      getBearing: () => 12,
      getPitch: () => 30,
      jumpTo,
    };
    const camera = captureMapCamera(map as never);
    expect(camera).toEqual({
      center: [-122.33, 47.61],
      zoom: 13.25,
      bearing: 12,
      pitch: 30,
    });
    restoreMapCamera(map as never, camera);
    expect(jumpTo).toHaveBeenCalledWith({
      center: [-122.33, 47.61],
      zoom: 13.25,
      bearing: 12,
      pitch: 30,
    });
  });

  it("whenStyleReady runs immediately when style is already loaded", () => {
    const fn = vi.fn();
    const map = {
      isStyleLoaded: () => true,
      on: vi.fn(),
      off: vi.fn(),
    };
    whenStyleReady(map as never, fn);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(map.on).not.toHaveBeenCalled();
  });

  it("whenStyleReady listens for styledata until loaded", () => {
    const fn = vi.fn();
    let loaded = false;
    const listeners = new Map<string, () => void>();
    const map = {
      isStyleLoaded: () => loaded,
      on: (event: string, handler: () => void) => {
        listeners.set(event, handler);
      },
      off: (event: string, handler: () => void) => {
        if (listeners.get(event) === handler) listeners.delete(event);
      },
    };
    whenStyleReady(map as never, fn);
    expect(fn).not.toHaveBeenCalled();
    loaded = true;
    listeners.get("styledata")?.();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});