import {
  type AppUrlState,
  serializeUrlState,
  validateAppUrlState,
} from "@/lib/urlState";

export type UrlNavigation = "push" | "replace";

export function commitUrlState(
  state: AppUrlState,
  nav: UrlNavigation,
): AppUrlState {
  const validated = validateAppUrlState(state);
  const qs = serializeUrlState(validated);
  const path = window.location.pathname;
  const url = qs ? `${path}?${qs}` : path;
  if (nav === "push") history.pushState(null, "", url);
  else history.replaceState(null, "", url);
  return validated;
}