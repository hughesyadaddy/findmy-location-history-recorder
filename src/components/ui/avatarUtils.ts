function mimeForBase64Face(data: string): string {
  if (data.startsWith("iVBOR")) return "image/png";
  if (data.startsWith("/9j/")) return "image/jpeg";
  if (data.startsWith("UklGR")) return "image/webp";
  if (data.startsWith("R0lGOD")) return "image/gif";
  return "image/png";
}

export function faceDataUrl(face?: string | null): string | null {
  if (!face?.trim()) return null;
  const trimmed = face.trim();
  if (trimmed.startsWith("data:")) return trimmed;
  return `data:${mimeForBase64Face(trimmed)};base64,${trimmed}`;
}

export function initialsFromName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const tokens = trimmed.split(/[\s_-]+/).filter(Boolean);
  if (tokens.length >= 2) {
    const first = tokens[0]![0] ?? "";
    const last = tokens[tokens.length - 1]![0] ?? "";
    const initials = `${first}${last}`.toUpperCase();
    return initials || "?";
  }
  const single = tokens[0] ?? trimmed;
  return (single.slice(0, 2) || "?").toUpperCase();
}

/** Live if last fix within 15 minutes. */
export function isLocationLive(tst: number | undefined | null, nowSec = Date.now() / 1000): boolean {
  if (tst == null || !Number.isFinite(tst)) return false;
  return nowSec - tst <= 15 * 60;
}

export function formatRelativeTime(tst: number | undefined | null): string {
  if (tst == null || !Number.isFinite(tst)) return "No location";
  const delta = Math.max(0, Math.floor(Date.now() / 1000 - tst));
  if (delta < 60) return "Just now";
  if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;
  if (delta < 86400) return `${Math.floor(delta / 3600)}h ago`;
  return `${Math.floor(delta / 86400)}d ago`;
}

export function formatDurationSeconds(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

export function formatClockRange(arriveTst: number, leaveTst: number): string {
  const fmt = (tst: number) =>
    new Date(tst * 1000).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  return `${fmt(arriveTst)} – ${fmt(leaveTst)}`;
}