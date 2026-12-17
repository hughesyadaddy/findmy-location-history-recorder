import type { ResolvedStopPlace } from "@/lib/api/places";

export type StopPlaceDisplay = {
  title: string;
  categoryLabel: string | null;
  addressLine: string | null;
  loadingFallback: string;
};

function showNearPrefix(place: ResolvedStopPlace): boolean {
  return (
    place.source !== "override" &&
    place.confidence === "medium" &&
    place.source !== "inferred" &&
    Boolean(place.name)
  );
}

function meaningfulCategory(place: ResolvedStopPlace): boolean {
  return place.category !== "place" || place.categoryLabel !== "Place";
}

/**
 * Primary line + category pill + address for history stop tiles.
 */
export function formatStopPlaceDisplay(
  placeLabel: string,
  place: ResolvedStopPlace | null | undefined,
  loading: boolean,
): StopPlaceDisplay {
  const loadingFallback = loading ? `${placeLabel} · …` : placeLabel;

  if (!place) {
    return {
      title: placeLabel,
      categoryLabel: null,
      addressLine: null,
      loadingFallback,
    };
  }

  const pill = meaningfulCategory(place) ? place.categoryLabel : null;

  if (place.name) {
    const title = showNearPrefix(place) ? `Near ${place.name}` : place.name;
    return {
      title,
      categoryLabel: pill,
      addressLine: place.address,
      loadingFallback,
    };
  }

  if (place.address) {
    return {
      title: place.address,
      categoryLabel: pill,
      addressLine: null,
      loadingFallback,
    };
  }

  const near = place.nearby[0];
  if (near) {
    return {
      title: `Near ${near.name}`,
      categoryLabel: near.categoryLabel,
      addressLine: place.address,
      loadingFallback,
    };
  }

  return {
    title: placeLabel,
    categoryLabel: pill,
    addressLine: place.address,
    loadingFallback,
  };
}

/** Minimized sheet peek: `Equinox · Gym` or `Home`. */
export function formatStopPeekTitle(
  place: ResolvedStopPlace | null | undefined,
  placeLabel: string,
): string {
  if (!place) return placeLabel;

  const display = formatStopPlaceDisplay(placeLabel, place, false);
  if (
    display.categoryLabel &&
    display.title &&
    display.title !== display.categoryLabel
  ) {
    return `${display.title} · ${display.categoryLabel}`;
  }
  return display.title || placeLabel;
}