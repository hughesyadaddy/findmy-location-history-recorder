import { nameMatchesQuery } from "@/lib/search/normalizeName";

export type PersonDirectoryEntry = { key: string; name: string };

/** Resolve URL `p` as device key or a single unambiguous display-name match. */
export function resolvePersonParam(
  p: string,
  directory: readonly PersonDirectoryEntry[],
): string | null {
  if (directory.some((d) => d.key === p)) return p;

  const matches = directory.filter((d) => nameMatchesQuery(d.name, p));
  if (matches.length === 1) return matches[0]!.key;
  return null;
}