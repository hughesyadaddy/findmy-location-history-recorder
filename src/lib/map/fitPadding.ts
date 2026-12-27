import type { PaddingOptions } from "maplibre-gl";

const BREATHE_PX = 24;
/** Extra space below the floating header so stop pins do not touch it. */
const HEADER_CLEARANCE_PX = 28;
/** Extra space above bottom sheet / viewport edge so 2-line stop labels never clip. */
const BOTTOM_LABEL_CLEARANCE_PX = 34;
/** Extra horizontal space so left/right stop labels stay inside the frame. */
const SIDE_LABEL_CLEARANCE_PX = 24;

const MAX_PAD_FRACTION = 0.65;

export type MapCanvasSize = { width: number; height: number };

export function mapFitPadding(
  inset: {
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
  },
  canvas?: MapCanvasSize,
): PaddingOptions {
  const padding: PaddingOptions = {
    top: (inset.top ?? 0) + BREATHE_PX + HEADER_CLEARANCE_PX,
    bottom: (inset.bottom ?? 0) + BREATHE_PX + BOTTOM_LABEL_CLEARANCE_PX,
    left: (inset.left ?? 0) + BREATHE_PX + SIDE_LABEL_CLEARANCE_PX,
    right: (inset.right ?? 0) + BREATHE_PX + SIDE_LABEL_CLEARANCE_PX,
  };
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
    return padding;
  }
  return clampMapFitPadding(padding, canvas.width, canvas.height);
}

/**
 * Ensures vertical and horizontal padding sums stay within MapLibre-safe limits.
 */
export function clampMapFitPadding(
  padding: PaddingOptions,
  canvasWidth: number,
  canvasHeight: number,
): PaddingOptions {
  const top = padding.top ?? 0;
  const bottom = padding.bottom ?? 0;
  const left = padding.left ?? 0;
  const right = padding.right ?? 0;

  const maxVertical = canvasHeight * MAX_PAD_FRACTION;
  const maxHorizontal = canvasWidth * MAX_PAD_FRACTION;

  let outTop = top;
  let outBottom = bottom;
  let outLeft = left;
  let outRight = right;

  const vSum = top + bottom;
  if (vSum > maxVertical && vSum > 0) {
    const scale = maxVertical / vSum;
    outTop = top * scale;
    outBottom = bottom * scale;
  }

  const hSum = left + right;
  if (hSum > maxHorizontal && hSum > 0) {
    const scale = maxHorizontal / hSum;
    outLeft = left * scale;
    outRight = right * scale;
  }

  return {
    top: outTop,
    bottom: outBottom,
    left: outLeft,
    right: outRight,
  };
}
