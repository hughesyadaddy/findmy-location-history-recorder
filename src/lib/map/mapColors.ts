import type { ResolvedMapTheme } from "@/lib/map/style";

export type MapThemeColors = {
  route: string;
  gapLine: string;
  seaGlass: string;
  markerStroke: string;
  abyss: string;
  navy: string;
  amber: string;
};

const LIGHT: MapThemeColors = {
  route: "#1D6FE0",
  gapLine: "#D97706",
  seaGlass: "#0D9488",
  markerStroke: "#FFFFFF",
  abyss: "#F5F8FC",
  navy: "#E9F1FC",
  amber: "#FFB938",
};

const DARK: MapThemeColors = {
  route: "#5B9BFF",
  gapLine: "#FFB938",
  seaGlass: "#2BD4C8",
  markerStroke: "#06101F",
  abyss: "#06101F",
  navy: "#11264A",
  amber: "#FFB938",
};

export function mapColorsForTheme(theme: ResolvedMapTheme): MapThemeColors {
  return theme === "light" ? LIGHT : DARK;
}