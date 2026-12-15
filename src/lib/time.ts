/** OwnTracks Recorder uses Unix seconds; guard ms mistakes. */
export function normalizeTst(tst: number): number {
  if (tst > 1e12) return Math.floor(tst / 1000);
  return tst;
}

export function formatLastSeen(tst: number): string {
  const sec = normalizeTst(tst);
  const now = Math.floor(Date.now() / 1000);
  let diff = now - sec;
  if (diff < 0) diff = 0;

  if (diff < 45) return "just now";
  if (diff < 90) return "1 min ago";
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 7200) return "1 hr ago";
  if (diff < 86_400) return `${Math.round(diff / 3600)} hr ago`;
  if (diff < 172_800) return "yesterday";
  return `${Math.round(diff / 86_400)} days ago`;
}