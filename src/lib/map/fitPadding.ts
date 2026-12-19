import type { PaddingOptions } from "maplibre-gl";

const BREATHE_PX = 24;

export function mapFitPadding(inset: {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}): PaddingOptions {
  return {
    top: (inset.top ?? 0) + BREATHE_PX,
    bottom: (inset.bottom ?? 0) + BREATHE_PX,
    left: (inset.left ?? 0) + BREATHE_PX,
    right: (inset.right ?? 0) + BREATHE_PX,
  };
}