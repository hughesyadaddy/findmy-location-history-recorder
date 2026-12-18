"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { NearbyPlace, PlaceCategory, StopPlaceResult } from "@/lib/api/places";
import {
  PLACE_CATEGORIES,
  deletePlaceOverride,
  savePlaceOverride,
  type StopPlaceInput,
} from "@/lib/api/places";
import type { Stop } from "@/lib/track/segment";

type Props = {
  user: string;
  stop: Stop;
  place: StopPlaceResult | undefined;
  allStops: StopPlaceInput[];
  onUpdated: (patch: Record<string, StopPlaceResult>) => void;
  onClose: () => void;
};

function isActiveNearby(place: StopPlaceResult | undefined, venue: NearbyPlace): boolean {
  if (!place?.name) return false;
  return (
    place.name === venue.name &&
    place.category === venue.category &&
    place.source === "override"
  );
}

function PlaceCorrectionPanel({
  user,
  stop,
  place,
  allStops,
  onUpdated,
  onClose,
}: Props) {
  const [customName, setCustomName] = useState(place?.name ?? "");
  const [category, setCategory] = useState<PlaceCategory>(
    place?.category ?? "place",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nearby = place?.nearby ?? [];

  const run = async (fn: () => Promise<Record<string, StopPlaceResult>>) => {
    setBusy(true);
    setError(null);
    try {
      const patch = await fn();
      onUpdated(patch);
      onClose();
    } catch {
      setError("Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const pickNearby = (venue: NearbyPlace) => {
    void run(() =>
      savePlaceOverride(
        {
          user,
          lat: stop.lat,
          lon: stop.lon,
          name: venue.name,
          category: venue.category,
          scope: "person",
        },
        allStops,
      ),
    );
  };

  const saveCustom = () => {
    const name = customName.trim();
    if (!name) return;
    void run(() =>
      savePlaceOverride(
        {
          user,
          lat: stop.lat,
          lon: stop.lon,
          name,
          category,
          scope: "person",
        },
        allStops,
      ),
    );
  };

  const resetOverride = () => {
    if (place?.overrideId == null) return;
    void run(() =>
      deletePlaceOverride(
        place.overrideId!,
        user,
        { lat: stop.lat, lon: stop.lon },
        allStops,
      ),
    );
  };

  return (
    <div
      className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-panel)] sm:rounded-2xl"
      data-place-correction-dialog
      role="dialog"
      aria-modal="true"
      aria-label="Correct place"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="shrink-0 border-b border-[var(--border)] px-4 py-3">
        <p className="text-sm font-semibold">Correct place</p>
        <p className="mt-0.5 text-xs text-[var(--muted)]">
          Stop · {new Date(stop.arriveTst * 1000).toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          })}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {nearby.length > 0 ? (
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Nearby venues
            </p>
            <ul className="mt-1.5 list-none space-y-1.5">
              {nearby.map((venue) => {
                const active = isActiveNearby(place, venue);
                return (
                  <li key={`${venue.name}-${venue.distanceM}`}>
                    <button
                      type="button"
                      disabled={busy}
                      className={`flex w-full items-center gap-2 rounded-md border px-2 py-2 text-left text-[16px] leading-tight transition-colors ${
                        active
                          ? "border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))]"
                          : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]"
                      }`}
                      onClick={() => pickNearby(venue)}
                    >
                      <span className="min-w-0 flex-1 font-medium">
                        {venue.name}
                      </span>
                      <span className="fmt-category-pill">
                        {venue.categoryLabel}
                      </span>
                      <span className="shrink-0 text-xs text-[var(--muted)]">
                        {Math.round(venue.distanceM)} m
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        <div className="mt-3 border-t border-[var(--border)] pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            Custom label
          </p>
          <div className="mt-1.5 flex flex-col gap-2">
            <input
              type="text"
              className="fmt-select w-full text-[16px]"
              placeholder="Place name"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
            />
            <select
              className="fmt-select w-full text-[16px]"
              value={category}
              onChange={(e) => setCategory(e.target.value as PlaceCategory)}
            >
              {PLACE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="fmt-primary-btn w-full text-[16px]"
              disabled={busy || !customName.trim()}
              onClick={saveCustom}
            >
              Save
            </button>
          </div>
        </div>

        {place?.source === "override" && place.overrideId != null ? (
          <button
            type="button"
            className="fmt-secondary-btn mt-2 w-full text-[16px]"
            disabled={busy}
            onClick={resetOverride}
          >
            Reset to auto
          </button>
        ) : null}

        {error ? (
          <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>
        ) : null}

        <button
          type="button"
          className="fmt-secondary-btn mt-2 w-full text-[16px]"
          disabled={busy}
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function PlaceCorrectionPopover(props: Props) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        className="absolute inset-0 bg-black/45"
        aria-label="Close place correction"
        onClick={props.onClose}
      />
      <div className="relative z-[1] w-full sm:max-w-lg">
        <PlaceCorrectionPanel {...props} />
      </div>
    </div>,
    document.body,
  );
}