// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { StopSegment, TripSegment } from "@/types/contracts";
import { StopSelectionContext, TripSelectionContext } from "./SelectionContext";

afterEach(cleanup);

const home: StopSegment = { kind: "stop", id: "home", arriveTst: 0, leaveTst: 1000, lat: 40.72, lon: -73.95, placeLabel: "Home" };
const crown: StopSegment = { kind: "stop", id: "crown", arriveTst: 1900, leaveTst: 2500, lat: 40.67, lon: -73.94, placeLabel: "Crown Heights" };
const home2: StopSegment = { kind: "stop", id: "home2", arriveTst: 3500, leaveTst: 9000, lat: 40.72, lon: -73.95, placeLabel: "Home" };
const out: TripSegment = { kind: "trip", id: "out", startTst: 1060, endTst: 1900, distanceM: 8200, pointTsts: [1060, 1900], originStopId: "home", destStopId: "crown", transport: { mode: "car", label: "Driving", confidence: "medium", avgSpeedKmh: 40, maxSpeedKmh: 60, reason: "" } };
const back: TripSegment = { kind: "trip", id: "back", startTst: 3100, endTst: 3420, distanceM: 7500, pointTsts: [3100, 3420], destStopId: "home2", transport: { mode: "car", label: "Driving", confidence: "medium", avgSpeedKmh: 40, maxSpeedKmh: 60, reason: "" } };
const stops = [home, crown, home2];
const trips = [out, back];

describe("selection context summaries", () => {
  it("shows Arrived / Stayed / Left for a selected stop, with legs clickable", () => {
    const onSelect = vi.fn();
    render(
      <StopSelectionContext stop={crown} stops={stops} trips={trips} gaps={[]} stopPlaces={{}} onSelect={onSelect} />,
    );
    const arrived = screen.getByTestId("stop-context-arrived");
    expect(arrived.textContent).toContain("Driving");
    expect(arrived.textContent).toContain("from");
    expect(arrived.textContent).toContain("Home");
    const stayed = screen.getByTestId("stop-context-stayed");
    expect(stayed.textContent).toContain("Crown Heights");
    expect(stayed.textContent).toContain("10m");
    const left = screen.getByTestId("stop-context-left");
    expect(left.textContent).toContain("Driving");
    expect(left.textContent).toContain("to");
    // Left leg is anchored at the stop's departure (2500), not the first moving fix (3100): 3420-2500 = 15m.
    expect(left.textContent).toContain("15m");
    fireEvent.click(arrived);
    expect(onSelect).toHaveBeenLastCalledWith("out");
    fireEvent.click(left);
    expect(onSelect).toHaveBeenLastCalledWith("back");
  });

  it("shows departure and arrival stops for a selected trip, clickable", () => {
    const onSelect = vi.fn();
    render(<TripSelectionContext trip={back} stops={stops} stopPlaces={{}} onSelect={onSelect} />);
    const dep = screen.getByTestId("trip-context-departure");
    expect(dep.textContent).toContain("Crown Heights");
    expect(dep.textContent).toContain("left");
    const arr = screen.getByTestId("trip-context-arrival");
    expect(arr.textContent).toContain("Home");
    expect(arr.textContent).toContain("arrived");
    expect(arr.textContent).toContain("stayed");
    fireEvent.click(dep);
    expect(onSelect).toHaveBeenLastCalledWith("crown");
    fireEvent.click(arr);
    expect(onSelect).toHaveBeenLastCalledWith("home2");
  });
});
