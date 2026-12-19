import type { PaddingOptions } from "maplibre-gl";

export function mapFitPadding(
  inset: { bottom?: number; top?: number; left?: number; right?: number },
  opts: { mobile?: boolean } = {},
): PaddingOptions {
  const mobile = opts.mobile ?? false;
  const bottom = (inset.bottom ?? 0) + (mobile ? 24 : 40);
  const top = (inset.top ?? 0) + (mobile ? 56 : 72);
  const side = mobile ? 28 : 48;
  return {
    top,
    bottom,
    left: (inset.left ?? 0) + side,
    right: (inset.right ?? 0) + side,
  };
}