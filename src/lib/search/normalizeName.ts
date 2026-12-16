/** Strip accents and fold special letters for case-insensitive name search. */

const SPECIAL_FOLDS: [RegExp, string][] = [
  [/ß/g, "ss"],
  [/ø/g, "o"],
  [/Ø/g, "o"],
  [/ł/g, "l"],
  [/Ł/g, "l"],
  [/æ/g, "ae"],
  [/Æ/g, "ae"],
];

export function normalizeForSearch(input: string): string {
  let s = input.trim().normalize("NFD").replace(/\p{M}/gu, "");
  for (const [re, rep] of SPECIAL_FOLDS) {
    s = s.replace(re, rep);
  }
  s = s.toLowerCase().replace(/\s+/g, " ").trim();
  return s;
}

/** True when normalized query matches full name prefix or any word prefix. */
export function nameMatchesQuery(name: string, query: string): boolean {
  const q = normalizeForSearch(query);
  if (!q) return true;
  const n = normalizeForSearch(name);
  if (n.startsWith(q)) return true;
  return n.split(" ").some((word) => word.startsWith(q));
}