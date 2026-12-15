/** Parse Recorder `from` / `to` bound (UTC `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm:ss`). */
export function parseRecorderBoundParam(param: string): number {
  if (/^\d{4}-\d{2}-\d{2}$/.test(param)) {
    const [y, m, d] = param.split("-").map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 1000);
  }
  const normalized = /[zZ]|[+-]\d{2}:?\d{2}$/.test(param) ? param : `${param}Z`;
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) return 0;
  return Math.floor(ms / 1000);
}

/** UTC timestamp string for Recorder /api/0/locations (`YYYY-MM-DDTHH:mm:ss`). */
export function toRecorderUtcParam(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  );
}