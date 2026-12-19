"use client";

import { useCallback, useSyncExternalStore } from "react";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "fmt-theme";

function readPreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return "system";
}

function systemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "dark";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === "system") return systemTheme();
  return pref;
}

function applyDom(pref: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(pref);
  document.documentElement.dataset.theme = resolved;
  return resolved;
}

let preference = readPreference();
let resolved: ResolvedTheme =
  typeof window !== "undefined" ? applyDom(preference) : "dark";
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      preference = readPreference();
      resolved = applyDom(preference);
      emit();
    }
  };
  const mq =
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-color-scheme: dark)")
      : null;
  const onMq = () => {
    if (preference !== "system") return;
    resolved = applyDom("system");
    emit();
  };
  window.addEventListener("storage", onStorage);
  mq?.addEventListener("change", onMq);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
    mq?.removeEventListener("change", onMq);
  };
}

export function setThemePreference(next: ThemePreference): void {
  preference = next;
  localStorage.setItem(STORAGE_KEY, next);
  resolved = applyDom(next);
  emit();
}

export function cycleThemePreference(current: ThemePreference): ThemePreference {
  const order: ThemePreference[] = ["system", "light", "dark"];
  const i = order.indexOf(current);
  return order[(i + 1) % order.length]!;
}

export function useTheme(): {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (p: ThemePreference) => void;
  cycle: () => void;
} {
  const snap = useSyncExternalStore(
    subscribe,
    () => `${preference}\x00${resolved}`,
    () => "system\x00dark",
  );
  const [pref, res] = snap.split("\x00") as [ThemePreference, ResolvedTheme];

  const setPreference = useCallback((p: ThemePreference) => {
    setThemePreference(p);
  }, []);

  const cycle = useCallback(() => {
    setThemePreference(cycleThemePreference(preference));
  }, []);

  return {
    preference: pref,
    resolved: res,
    setPreference,
    cycle,
  };
}