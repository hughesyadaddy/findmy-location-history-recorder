/** Whether the person detail panel should show the loading skeleton. */
export function shouldShowPersonHistorySkeleton(opts: {
  selectedKey: string | null;
  rosterReady: boolean;
  historyOpen: boolean;
  historyReady: boolean;
  historyError: string | null;
}): boolean {
  const { selectedKey, rosterReady, historyOpen, historyReady, historyError } =
    opts;
  return (
    Boolean(selectedKey) &&
    (!rosterReady || (historyOpen && !historyReady && !historyError))
  );
}