// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SubwayLinePillRow, uniqueLinesForPillDisplay } from "./SubwayLinePill";

describe("SubwayLinePill", () => {
  it("uniqueLinesForPillDisplay drops duplicate trunk ids", () => {
    expect(uniqueLinesForPillDisplay(["F", "FX", "F"])).toEqual(["F"]);
  });

  it("renders a single F pill when leg lines repeat F and FX", () => {
    render(
      <SubwayLinePillRow
        legs={[
          {
            lines: ["F", "FX", "F"],
            fromStation: "A",
            toStation: "B",
            colorHex: "#FF6319",
            textColorHex: "#FFFFFF",
          },
        ]}
      />,
    );
    expect(screen.getAllByText("F")).toHaveLength(1);
  });
});