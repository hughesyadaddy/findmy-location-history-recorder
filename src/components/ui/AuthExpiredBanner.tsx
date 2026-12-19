"use client";

import type { AuthExpiredBannerProps } from "@/types/contracts";

export function AuthExpiredBanner({ auth }: AuthExpiredBannerProps) {
  if (auth.status !== "expired") return null;

  const rd =
    typeof window !== "undefined"
      ? encodeURIComponent(window.location.pathname + window.location.search)
      : "";
  const href =
    auth.loginUrl ||
    (rd ? `/auth/?rd=${rd}` : "/auth/");

  return (
    <div
      className="c2-card pointer-events-auto relative z-[1100] mx-3 mt-3 flex flex-wrap items-center justify-between gap-3 border-[rgb(255_185_56/0.35)] bg-[linear-gradient(180deg,rgb(21_59_103/0.55),rgb(6_16_31/0.45))]"
      role="status"
      data-auth-expired-banner
    >
      <div className="min-w-0">
        <p className="c2-display text-sm text-[var(--c2-paper)]">Session expired</p>
        <p className="mt-0.5 text-xs text-[var(--c2-muted)]">
          {auth.reason ?? "Sign in again through Authelia to keep viewing locations."}
        </p>
      </div>
      <a href={href} className="c2-btn-petrol shrink-0 no-underline">
        Sign in
      </a>
    </div>
  );
}