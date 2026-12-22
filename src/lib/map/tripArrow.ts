import type { ExpressionSpecification } from "@maplibre/maplibre-gl-style-spec";
import type { Map as MapLibreMap } from "maplibre-gl";
import { TRIP_ARROW_IMAGE } from "@/lib/map/constants";
import type { ResolvedMapTheme } from "@/lib/map/style";

/** East-pointing chevron for `symbol-placement: line` (sprite forward axis is +X). */
export const TRIP_ARROW_SPRITE_SIZE = 24;
export const TRIP_ARROW_PIXEL_RATIO = 2;

export const TRIP_ARROW_MAX_ICON_SIZE = 0.75;

/** Icon-size stops (lineOpacity → size); peak kept ≤ {@link TRIP_ARROW_MAX_ICON_SIZE}. */
export const TRIP_ARROW_ICON_SIZE_STOPS: readonly number[] = [
  0.38, 0.44, 0.48, 0.5,
];

export const tripsArrowsIconSize: ExpressionSpecification = [
  "interpolate",
  ["linear"],
  ["get", "lineOpacity"],
  0.22,
  TRIP_ARROW_ICON_SIZE_STOPS[0],
  0.38,
  TRIP_ARROW_ICON_SIZE_STOPS[1],
  0.92,
  TRIP_ARROW_ICON_SIZE_STOPS[2],
  0.95,
  TRIP_ARROW_ICON_SIZE_STOPS[3],
];

export const tripsArrowsIconOpacity: ExpressionSpecification = [
  "interpolate",
  ["linear"],
  ["get", "lineOpacity"],
  0.22,
  0.5,
  0.38,
  0.58,
  0.92,
  0.9,
  0.95,
  0.95,
];

/** Layout for the trips direction chevrons along route lines. */
export const tripsArrowsLayerLayout = {
  "symbol-placement": "line" as const,
  "symbol-spacing": 98,
  "icon-allow-overlap": true,
  "icon-ignore-placement": true,
  "icon-rotation-alignment": "map" as const,
  "icon-pitch-alignment": "map" as const,
  "icon-keep-upright": false,
  "icon-rotate": 0,
};

export type TripArrowChevronGeometry = {
  tip: { x: number; y: number };
  tail: { x: number; y: number };
  top: { x: number; y: number };
  bottom: { x: number; y: number };
};

/** Chevron vertices in canvas space; tip on +X, symmetric about horizontal midline. */
export function tripArrowChevronGeometry(
  size: number = TRIP_ARROW_SPRITE_SIZE,
): TripArrowChevronGeometry {
  const midY = size / 2;
  return {
    tip: { x: size - 5, y: midY },
    tail: { x: 8, y: midY },
    top: { x: 6, y: midY - 6 },
    bottom: { x: 6, y: midY + 6 },
  };
}

const TRIP_ARROW_THEME_STYLES: Record<
  ResolvedMapTheme,
  { fill: string; stroke: string }
> = {
  light: { fill: "#FFFFFF", stroke: "#0F766E" },
  dark: { fill: "#E0F2FE", stroke: "#0F172A" },
};

/** Draw compact east-pointing chevron with themed fill and outline. */
export function drawTripArrowChevron(
  ctx: CanvasRenderingContext2D,
  size: number,
  fill: string,
  stroke: string,
): void {
  const { tip, tail, top, bottom } = tripArrowChevronGeometry(size);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(top.x, top.y);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(bottom.x, bottom.y);
  ctx.lineTo(tail.x, tail.y);
  ctx.closePath();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.fill();
}

type TripArrowRegState = { theme: ResolvedMapTheme };

const tripArrowRegistration = new WeakMap<MapLibreMap, TripArrowRegState>();

function buildTripArrowImageData(
  theme: ResolvedMapTheme,
): ImageData | null {
  const size = TRIP_ARROW_SPRITE_SIZE;
  const pixelRatio = TRIP_ARROW_PIXEL_RATIO;
  const canvas = document.createElement("canvas");
  canvas.width = size * pixelRatio;
  canvas.height = size * pixelRatio;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(pixelRatio, pixelRatio);
  ctx.clearRect(0, 0, size, size);
  const { fill, stroke } = TRIP_ARROW_THEME_STYLES[theme];
  drawTripArrowChevron(ctx, size, fill, stroke);
  return ctx.getImageData(0, 0, size * pixelRatio, size * pixelRatio);
}

export function registerTripArrowImage(
  map: MapLibreMap,
  theme: ResolvedMapTheme,
): void {
  const prev = tripArrowRegistration.get(map);
  if (prev?.theme === theme && map.hasImage(TRIP_ARROW_IMAGE)) {
    return;
  }

  const imageData = buildTripArrowImageData(theme);
  if (!imageData) return;

  const pixelRatio = TRIP_ARROW_PIXEL_RATIO;
  if (map.hasImage(TRIP_ARROW_IMAGE)) {
    try {
      map.updateImage(TRIP_ARROW_IMAGE, imageData);
    } catch {
      try {
        map.removeImage(TRIP_ARROW_IMAGE);
      } catch {
        /* ignore */
      }
      map.addImage(TRIP_ARROW_IMAGE, imageData, { pixelRatio });
    }
  } else {
    map.addImage(TRIP_ARROW_IMAGE, imageData, { pixelRatio });
  }
  tripArrowRegistration.set(map, { theme });
}