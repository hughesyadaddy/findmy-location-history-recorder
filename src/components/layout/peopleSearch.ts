import { normalizeSearchText } from "@/lib/search/peopleSearch";

/** @deprecated alias — use {@link normalizeSearchText} from `src/lib/search/peopleSearch`. */
export function normalizeForSearch(input: string): string {
  return normalizeSearchText(input);
}

export function nameMatchesQuery(name: string, query: string): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  const n = normalizeSearchText(name);
  if (n.startsWith(q)) return true;
  return n.split(" ").some((word) => word.startsWith(q));
}