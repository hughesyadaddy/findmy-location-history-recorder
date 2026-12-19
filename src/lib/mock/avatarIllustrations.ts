/** Fictional illustrated avatars — SVG data URIs only (no real people). */

const PALETTES = [
  { hair: "#3d2c5c", skin: "#f5d0b5", shirt: "#0d9488", bg: "#e0f2f1" },
  { hair: "#1e3a5f", skin: "#e8b796", shirt: "#2563eb", bg: "#dbeafe" },
  { hair: "#5c2d0e", skin: "#c68642", shirt: "#c026d3", bg: "#fae8ff" },
  { hair: "#2f1810", skin: "#8d5524", shirt: "#ea580c", bg: "#ffedd5" },
  { hair: "#4a044e", skin: "#ffdfc4", shirt: "#7c3aed", bg: "#ede9fe" },
  { hair: "#14532d", skin: "#f0c9a0", shirt: "#15803d", bg: "#dcfce7" },
] as const;

function svgAvatar(skin: string, hair: string, shirt: string, bg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="${bg}"/><ellipse cx="32" cy="38" rx="18" ry="14" fill="${shirt}"/><circle cx="32" cy="26" r="14" fill="${skin}"/><path d="M18 24c2-10 12-14 14-14s12 4 14 14c-8-4-20-4-28 0z" fill="${hair}"/><circle cx="26" cy="26" r="1.8" fill="#1e293b"/><circle cx="38" cy="26" r="1.8" fill="#1e293b"/><path d="M28 32q4 3 8 0" stroke="#9a3412" stroke-width="1.5" fill="none" stroke-linecap="round"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function mockIllustratedFace(personIndex: number): string {
  const p = PALETTES[personIndex % PALETTES.length]!;
  return svgAvatar(p.skin, p.hair, p.shirt, p.bg);
}