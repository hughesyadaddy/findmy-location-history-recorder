"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CategoryPill } from "@/components/ui/CategoryPill";
import { PLACE_CATEGORIES } from "@/components/history/categoryMeta";
import type {
  NearbyPlace,
  PlaceCategory,
  PlaceFixModalProps,
  PlaceOverrideRequest,
} from "@/types/contracts";

const OVERRIDE_RADIUS_M = 60;

type OverrideScope = "person" | "all";

export type PlaceFixModalExtras = PlaceFixModalProps & {
  /** OwnTracks username for person-scoped overrides. */
  user: string;
};

function isActiveNearby(
  initialName: string | null | undefined,
  initialCategory: PlaceCategory,
  hasOverride: boolean,
  venue: NearbyPlace,
): boolean {
  if (!hasOverride || !initialName) return false;
  return initialName === venue.name && initialCategory === venue.category;
}

function PlaceFixModalPanel({
  stop,
  initial,
  onSave,
  onClearOverride,
  onClose,
  user,
}: PlaceFixModalExtras) {
  const [customName, setCustomName] = useState(initial?.name ?? "");
  const [category, setCategory] = useState<PlaceCategory>(initial?.category ?? "place");
  const [scope, setScope] = useState<OverrideScope>("person");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const nearby = initial?.nearby ?? [];
  const overrideId = initial?.overrideId ?? null;

  const buildRequest = (name: string, cat: PlaceCategory): PlaceOverrideRequest => ({
    user: scope === "all" ? "*" : user,
    lat: stop.lat,
    lon: stop.lon,
    radiusM: OVERRIDE_RADIUS_M,
    name,
    category: cat,
  });

  const run = async (req: PlaceOverrideRequest) => {
    setBusy(true);
    setError(null);
    try {
      await onSave(req);
      onClose();
    } catch {
      setError("Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const pickNearby = (venue: NearbyPlace) => {
    void run(buildRequest(venue.name, venue.category));
  };

  const saveCustom = () => {
    const name = customName.trim();
    if (!name) return;
    void run(buildRequest(name, category));
  };

  const clearOverride = () => {
    if (overrideId == null) return;
    setBusy(true);
    setError(null);
    void onClearOverride(overrideId)
      .then(onClose)
      .catch(() => setError("Could not remove override."))
      .finally(() => setBusy(false));
  };

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-end justify-center bg-[color-mix(in_srgb,var(--c2-shade)_65%,transparent)] p-0 sm:items-center sm:p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-[var(--c2-border)] bg-[var(--c2-panel-strong)] shadow-2xl backdrop-blur-xl sm:max-h-[min(90dvh,640px)] sm:rounded-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="Fix place"
        data-place-fix-modal
        data-place-correction-dialog
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 border-b border-[var(--c2-border)] px-4 py-3">
          <p className="c2-display text-sm text-[var(--c2-paper)]">Fix place</p>
          <p className="mt-0.5 text-xs text-[var(--c2-muted)]">
            Stop ·{" "}
            {new Date(stop.arriveTst * 1000).toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
            })}
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {nearby.length > 0 ? (
            <FixSection title="Nearby venues">
              <ul className="mt-2 list-none space-y-2">
                {nearby.map((venue) => {
                  const active = isActiveNearby(
                    initial?.name,
                    initial?.category ?? "place",
                    overrideId != null,
                    venue,
                  );
                  return (
                    <li key={`${venue.name}-${venue.distanceM}`}>
                      <button
                        type="button"
                        disabled={busy}
                        className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-base leading-tight ${
                          active
                            ? "border-[var(--c2-sea-glass)] bg-[rgb(43_212_200/0.12)]"
                            : "border-[var(--c2-border)] hover:bg-[rgb(21_59_103/0.35)]"
                        }`}
                        onClick={() => pickNearby(venue)}
                      >
                        <span className="min-w-0 flex-1 font-medium text-[var(--c2-paper)]">
                          {venue.name}
                        </span>
                        <CategoryPill category={venue.category} label={venue.categoryLabel} />
                        <span className="shrink-0 text-xs text-[var(--c2-muted)]">
                          {Math.round(venue.distanceM)} m
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </FixSection>
          ) : null}

          <div className="mt-4 border-t border-[var(--c2-border)] pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--c2-muted)]">
              Custom label
            </p>
            <input
              type="text"
              className="c2-input mt-2 text-base"
              placeholder="Place name"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
            />
            <select
              className="c2-input mt-2 text-base"
              value={category}
              onChange={(e) => setCategory(e.target.value as PlaceCategory)}
            >
              {PLACE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="mt-4">
            <legend className="text-xs font-semibold uppercase tracking-wide text-[var(--c2-muted)]">
              Override scope
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-2 text-sm text-[var(--c2-lead)]">
                <input
                  type="radio"
                  name="override-scope"
                  checked={scope === "person"}
                  onChange={() => setScope("person")}
                />
                {user ? `Person (${user})` : "This person"}
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-[var(--c2-lead)]">
                <input
                  type="radio"
                  name="override-scope"
                  checked={scope === "all"}
                  onChange={() => setScope("all")}
                />
                Everyone
              </label>
            </div>
          </fieldset>

          {error ? <p className="mt-3 text-sm text-[var(--c2-amber)]">{error}</p> : null}
        </div>

        <div
          className="flex shrink-0 flex-wrap gap-2 border-t border-[var(--c2-border)] p-4"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          {overrideId != null ? (
            <button
              type="button"
              className="rounded-xl border border-[var(--c2-border)] px-3 py-2 text-sm font-semibold text-[var(--c2-amber)]"
              disabled={busy}
              onClick={clearOverride}
            >
              Reset override
            </button>
          ) : null}
          <button type="button" className="c2-btn-petrol flex-1" disabled={busy} onClick={saveCustom}>
            {busy ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            className="rounded-xl border border-[var(--c2-border)] px-3 py-2 text-sm font-semibold text-[var(--c2-muted)]"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

export function PlaceFixModal(props: PlaceFixModalExtras) {
  const canPortal = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  if (!props.open || !canPortal) return null;
  return createPortal(
    <PlaceFixModalPanel
      key={`${props.stop.id}:${props.initial?.name ?? ""}:${props.initial?.overrideId ?? ""}`}
      {...props}
    />,
    document.body,
  );
}

function FixSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--c2-muted)]">
        {title}
      </p>
      {children}
    </div>
  );
}