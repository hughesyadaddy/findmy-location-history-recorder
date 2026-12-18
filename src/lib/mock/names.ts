/** Fictional names for mock data — not real people. */
export const MOCK_FIRST = [
  "Avery",
  "Blake",
  "Casey",
  "Drew",
  "Ellis",
  "Finley",
  "Gray",
  "Harper",
  "Indigo",
  "Jules",
  "Kai",
  "Logan",
  "Morgan",
  "Noel",
  "Oakley",
  "Parker",
  "Quinn",
  "Reese",
  "Sage",
  "Taylor",
  "Uri",
  "Vale",
  "Winter",
  "Xander",
  "Yael",
  "Zion",
  "Arden",
  "Bay",
  "Cedar",
  "Denver",
  "Emery",
  "Fallon",
  "Galen",
  "Hollis",
  "Ira",
  "Jasper",
  "Kit",
  "Lane",
  "Marlow",
  "Nico",
  "Onyx",
  "Perry",
  "Rowan",
  "Shay",
  "Tatum",
  "Urban",
  "Vesper",
  "Wren",
  "Zephyr",
  "Ash",
] as const;

export const MOCK_LAST = [
  "Rivera",
  "Chen",
  "Patel",
  "Nguyen",
  "Kim",
  "Brooks",
  "Foster",
  "Hayes",
  "Lopez",
  "Wright",
  "Coleman",
  "Reed",
  "Morgan",
  "Bell",
  "Murphy",
  "Cook",
  "Rogers",
  "Bailey",
  "Cooper",
  "Richardson",
] as const;

export function mockFullName(index: number): string {
  if (index === 0) return "José Müller";
  const first = MOCK_FIRST[index % MOCK_FIRST.length];
  const last = MOCK_LAST[(index * 7) % MOCK_LAST.length];
  return `${first} ${last}`;
}

export function mockUserAlias(index: number): string {
  return `friend${String(index + 1).padStart(2, "0")}`;
}