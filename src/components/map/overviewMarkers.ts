/** Overview/cluster person pins are hidden when viewing one person's history. */
export function suppressOverviewPersonMarkers(
  historyMode: boolean,
  selectedKey: string | null,
): boolean {
  return Boolean(historyMode && selectedKey);
}