/** Notifies subscribers when the URL changes via push/replace (popstate is separate). */
const urlChangeListeners = new Set<() => void>();

export function subscribeUrlChanges(onStoreChange: () => void): () => void {
  urlChangeListeners.add(onStoreChange);
  return () => {
    urlChangeListeners.delete(onStoreChange);
  };
}

export function notifyUrlChange(): void {
  for (const listener of urlChangeListeners) {
    listener();
  }
}

export function readLocationSearch(): string {
  if (typeof window === "undefined") return "";
  return window.location.search;
}