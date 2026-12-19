import type { RecorderLocation } from "@/types/contracts";

export function mergeRecorderFace(
  existing: RecorderLocation | undefined,
  incoming: RecorderLocation,
): RecorderLocation {
  if (!existing) return incoming;
  return {
    ...existing,
    ...incoming,
    face: incoming.face?.trim() ? incoming.face : existing.face,
  };
}

/** Merge live ticks by `tst`; never drop an existing `face` when the update omits it. */
export function mergeLiveLocations(
  history: readonly RecorderLocation[],
  patches: readonly RecorderLocation[],
  user: string,
  device: string,
): RecorderLocation[] {
  const relevant = patches.filter(
    (p) => p.username === user && p.device === device,
  );
  if (!relevant.length) return [...history];

  const byTst = new Map(history.map((p) => [p.tst, p]));
  for (const loc of relevant) {
    byTst.set(loc.tst, mergeRecorderFace(byTst.get(loc.tst), loc));
  }
  return Array.from(byTst.values()).sort((a, b) => a.tst - b.tst);
}

export function mergeLastRowsPreservingFace(
  prev: readonly RecorderLocation[],
  locs: readonly RecorderLocation[],
): RecorderLocation[] {
  const byKey = new Map<string, RecorderLocation>();
  for (const p of prev) {
    byKey.set(`${p.username}/${p.device}`, p);
  }
  for (const loc of locs) {
    const key = `${loc.username}/${loc.device}`;
    byKey.set(key, mergeRecorderFace(byKey.get(key), loc));
  }
  return Array.from(byKey.values());
}