import type { PersonSummary } from "@/types/contracts";

export function normalizeSearchText(str: string): string {
  return str
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

type MatchField = "displayName" | "username" | "device";

interface ScoredPerson {
  person: PersonSummary;
  score: number;
  field: MatchField;
}

function scoreField(normalizedQuery: string, rawValue: string): number | null {
  const normalizedValue = normalizeSearchText(rawValue);
  if (!normalizedValue.includes(normalizedQuery)) return null;
  if (normalizedValue.startsWith(normalizedQuery)) return 0;
  return 1;
}

function bestScore(
  normalizedQuery: string,
  person: PersonSummary,
): ScoredPerson | null {
  const candidates: Array<[MatchField, string]> = [
    ["displayName", person.displayName],
    ["username", person.username],
    ["device", person.device],
  ];

  let best: ScoredPerson | null = null;
  for (const [field, value] of candidates) {
    const score = scoreField(normalizedQuery, value);
    if (score === null) continue;
    if (
      !best ||
      score < best.score ||
      (score === best.score && field === "displayName")
    ) {
      best = { person, score, field };
    }
  }
  return best;
}

/**
 * Accent-insensitive people filter; prefix matches rank above substring matches.
 */
export function filterPeople(
  people: PersonSummary[],
  query: string,
): PersonSummary[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [...people];

  const scored: ScoredPerson[] = [];
  for (const person of people) {
    const match = bestScore(normalizedQuery, person);
    if (match) scored.push(match);
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    const nameA = normalizeSearchText(a.person.displayName);
    const nameB = normalizeSearchText(b.person.displayName);
    return nameA.localeCompare(nameB);
  });

  return scored.map((s) => s.person);
}