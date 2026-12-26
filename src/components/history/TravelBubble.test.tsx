// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TravelBubble, getTravelModeVisual } from "./TravelBubble";
import { TRAVEL_MODE_ACCENT } from "./travelBubbleUtils";
import type {
  StopPlaceResult,
  StopSegment,
  TransportMode,
  TripSegment,
} from "@/types/contracts";

const baseTrip = (
  overrides: Partial<TripSegment> = {},
): TripSegment => ({
  kind: "trip",
  id: "trip-1000",
  startTst: 1_700_000_000,
  endTst: 1_700_001_860,
  distanceM: 5790,
  pointTsts: [1_700_000_000, 1_700_001_860],
  durationS: 31 * 60,
  ...overrides,
});

const prevStop: StopSegment = {
  kind: "stop",
  id: "stop-home",
  arriveTst: 1_699_990_000,
  leaveTst: 1_700_000_000,
  lat: 40.7,
  lon: -74.0,
  placeLabel: "Home",
};

const nextStop: StopSegment = {
  kind: "stop",
  id: "stop-work",
  arriveTst: 1_700_001_860,
  leaveTst: 1_700_010_000,
  lat: 40.75,
  lon: -73.98,
  placeLabel: "Residences at 35 Hudson",
};

const stopPlaces: Record<string, StopPlaceResult> = {
  "stop-home": {
    name: "Home",
    category: "home",
    categoryLabel: "Home",
    address: null,
    nearby: [],
    source: "inferred",
    confidence: "high",
  },
  "stop-work": {
    name: "Residences at 35 Hudson",
    category: "work",
    categoryLabel: "Work",
    address: null,
    nearby: [],
    source: "inferred",
    confidence: "medium",
  },
};

describe("TravelBubble", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders mode label, formatted distance, duration, clock range, and route names", () => {
    const trip = baseTrip({
      transport: {
        mode: "subway",
        label: "Subway",
        confidence: "high",
        avgSpeedKmh: 29,
        maxSpeedKmh: 45,
        reason: "Underground corridor",
      },
    });

    render(
      <ol>
        <TravelBubble
          trip={trip}
          stops={[prevStop, nextStop]}
          stopPlaces={stopPlaces}
          selected={false}
          onSelect={() => {}}
        />
      </ol>,
    );

    expect(screen.getByText("Subway")).toBeTruthy();
    expect(screen.getByText(/31m/)).toBeTruthy();
    expect(screen.getByText(/3\.6 mi/)).toBeTruthy();
    expect(screen.queryByText(/5790/)).toBeNull();
    expect(screen.getByText(/Home/)).toBeTruthy();
    expect(screen.getByText(/Residences at 35 Hudson/)).toBeTruthy();
    expect(screen.getByText(/Underground corridor/)).toBeTruthy();
    const article = document.querySelector('[data-timeline-key="trip:trip-1000"]');
    expect(article?.getAttribute("data-travel-mode")).toBe("subway");
  });

  it("selects on first click and clears the selection when clicked again", () => {
    const onSelect = vi.fn();
    const onTripFocus = vi.fn();
    const trip = baseTrip({
      transport: {
        mode: "car",
        label: "Driving",
        confidence: "medium",
        avgSpeedKmh: 40,
        maxSpeedKmh: 55,
        reason: "Road speeds",
      },
    });

    const { rerender } = render(
      <ol>
        <TravelBubble
          trip={trip}
          stops={[prevStop, nextStop]}
          stopPlaces={stopPlaces}
          selected={false}
          onSelect={onSelect}
          onTripFocus={onTripFocus}
        />
      </ol>,
    );

    const article = document.querySelector('[data-timeline-key="trip:trip-1000"]')!;
    fireEvent.click(within(article as HTMLElement).getByRole("button"));
    expect(onSelect).toHaveBeenCalledWith("trip-1000");
    expect(onTripFocus).toHaveBeenCalledWith("trip-1000");

    onSelect.mockClear();
    onTripFocus.mockClear();
    rerender(
      <ol>
        <TravelBubble
          trip={trip}
          stops={[prevStop, nextStop]}
          stopPlaces={stopPlaces}
          selected
          onSelect={onSelect}
          onTripFocus={onTripFocus}
        />
      </ol>,
    );
    const selectedArticle = document.querySelector('[data-timeline-key="trip:trip-1000"]')!;
    fireEvent.click(
      (selectedArticle as HTMLElement).querySelector<HTMLElement>(
        "button.fmt-timeline-selectable",
      )!,
    );
    expect(onSelect).toHaveBeenCalledWith(null);
    expect(onTripFocus).not.toHaveBeenCalled();
  });

  it("shows MTA line bullets, transfer station, Citi Bike badge, and evidence cue", () => {
    const trip = baseTrip({
      transport: {
        mode: "subway",
        label: "Subway",
        confidence: "high",
        avgSpeedKmh: 29,
        maxSpeedKmh: 45,
        reason: "Matched NYC subway",
        subtype: "citibike",
        transit: {
          system: "nyc-subway",
          legs: [
            {
              lines: ["7"],
              fromStation: "Vernon Blvd-Jackson Av",
              toStation: "Court Sq",
              colorHex: "#B933AD",
              textColorHex: "#FFFFFF",
            },
            {
              lines: ["E"],
              fromStation: "Court Sq",
              toStation: "Jamaica Center",
              colorHex: "#0039A6",
              textColorHex: "#FFFFFF",
            },
          ],
          transfers: ["Court Sq"],
          signals: ["Citi Bike docks · 11 mph"],
        },
      },
    });

    render(
      <ol>
        <TravelBubble
          trip={trip}
          stops={[]}
          stopPlaces={{}}
          selected={false}
          onSelect={() => {}}
        />
      </ol>,
    );

    expect(screen.getByTestId("subway-line-pill-row")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("E")).toBeTruthy();
    expect(screen.getByText(/Transfer at Court Sq/)).toBeTruthy();
    expect(screen.getByText(/Estimated subway line/i)).toBeTruthy();
    expect(screen.getByTestId("citibike-badge")).toBeTruthy();
    expect(screen.getByText(/Citi Bike docks/)).toBeTruthy();
  });

  it("groups shared-trunk N and W on one leg", () => {
    const trip = baseTrip({
      id: "trip-nw",
      transport: {
        mode: "subway",
        label: "Subway",
        confidence: "high",
        avgSpeedKmh: 25,
        maxSpeedKmh: 40,
        reason: "NYC subway",
        transit: {
          system: "nyc-subway",
          legs: [
            {
              lines: ["N", "W"],
              fromStation: "Astoria-Ditmars",
              toStation: "Union St",
              colorHex: "#FCCC0A",
              textColorHex: "#000000",
            },
          ],
          transfers: [],
          signals: [],
        },
      },
    });

    render(
      <ol>
        <TravelBubble
          trip={trip}
          stops={[]}
          stopPlaces={{}}
          selected={false}
          onSelect={() => {}}
        />
      </ol>,
    );

    expect(screen.getByText("N")).toBeTruthy();
    expect(screen.getByText("W")).toBeTruthy();
  });

  it("uses a unique accent color for every transport mode", () => {
    const accents = new Set(
      (["car", "subway", "train", "plane", "walk", "bike", "transit"] as TransportMode[]).map(
        (mode) => TRAVEL_MODE_ACCENT[mode],
      ),
    );
    expect(accents.size).toBe(7);
  });

  it.each<TransportMode>([
    "car",
    "subway",
    "train",
    "plane",
    "walk",
    "bike",
    "transit",
  ])("tags the article with data-travel-mode=%s", (mode) => {
    const trip = baseTrip({
      id: `trip-${mode}`,
      transport: {
        mode,
        label: "Mode",
        confidence: "low",
        avgSpeedKmh: 10,
        maxSpeedKmh: 12,
        reason: "test",
      },
    });
    render(
      <ol>
        <TravelBubble
          trip={trip}
          stops={[]}
          stopPlaces={{}}
          selected={false}
          onSelect={() => {}}
        />
      </ol>,
    );
    const article = document.querySelector(`[data-timeline-key="trip:trip-${mode}"]`);
    expect(article?.getAttribute("data-travel-mode")).toBe(mode);
    expect(getTravelModeVisual(trip).accent).toBe(TRAVEL_MODE_ACCENT[mode]);
  });
});