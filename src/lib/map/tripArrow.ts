/** East-pointing chevron for `symbol-placement: line` (sprite forward axis is +X). */
export const TRIP_ARROW_SPRITE_SIZE = 24;

export const TRIP_ARROW_MAX_ICON_SIZE = 0.75;

/** Layout for the trips direction chevrons along route lines. */
export const tripsArrowsLayerLayout = {
  "symbol-placement": "line" as const,
  "symbol-spacing": 98,
  "icon-allow-overlap": true,
  "icon-rotation-alignment": "map" as const,
  "icon-pitch-alignment": "map" as const,
  "icon-keep-upright": false,
  "icon-rotate": 0,
  "icon-size": 0.5,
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

/** Draw compact east-pointing chevron fill for an SDF map image. */
export function drawTripArrowChevron(
  ctx: CanvasRenderingContext2D,
  size: number = TRIP_ARROW_SPRITE_SIZE,
): void {
  const { tip, tail, top, bottom } = tripArrowChevronGeometry(size);
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(top.x, top.y);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(bottom.x, bottom.y);
  ctx.lineTo(tail.x, tail.y);
  ctx.closePath();
  ctx.fill();
}

export function createTripArrowImageData(
  size: number = TRIP_ARROW_SPRITE_SIZE,
): ImageData | null {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  drawTripArrowChevron(ctx, size);
  return ctx.getImageData(0, 0, size, size);
}