import type { ResolvedMapTheme } from "@/lib/map/style";

export type MapThemeColors = {
  route: string;
  incoming: string;
  outgoing: string;
  gapLine: string;
  seaGlass: string;
  markerStroke: string;
  abyss: string;
  navy: string;
  amber: string;
  pillText: string;
  pillHalo: string;
  thermalIntensity: number;
};

const LIGHT: MapThemeColors = {
  route: "#0284C7",
  incoming: "#16A34A",
  outgoing: "#DB2777",
  gapLine: "#64748B",
  seaGlass: "#0D9488",
  markerStroke: "#FFFFFF",
  abyss: "#F5F8FC",
  navy: "#E9F1FC",
  amber: "#F59E0B",
  pillText: "#0F172A",
  pillHalo: "rgba(255,255,255,0.94)",
  thermalIntensity: 0.52,
};

const DARK: MapThemeColors = {
  route: "#38BDF8",
  incoming: "#22C55E",
  outgoing: "#EC4899",
  gapLine: "#94A3B8",
  seaGlass: "#14B8A6",
  markerStroke: "#0F172A",
  abyss: "#0F172A",
  navy: "#1E293B",
  amber: "#FBBF24",
  pillText: "#F8FAFC",
  pillHalo: "rgba(15,23,42,0.92)",
  thermalIntensity: 0.72,
};

export function mapColorsForTheme(theme: ResolvedMapTheme): MapThemeColors {
  return theme === "light" ? LIGHT : DARK;
}
