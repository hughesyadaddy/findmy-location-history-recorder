export type MapInset = {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
};

export function mapFitPadding(inset: MapInset, opts?: { mobile?: boolean }) {
  const mobile = opts?.mobile ?? false;
  const bottom = Math.max(72, (inset.bottom ?? 0) + (mobile ? 20 : 120));
  return {
    top: inset.top ?? 72,
    bottom,
    left: inset.left ?? 56,
    right: mobile ? 24 : (inset.right ?? 400),
  };
}