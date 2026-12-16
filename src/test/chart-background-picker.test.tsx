import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChartBackgroundPicker } from "@/components/ChartBackgroundPicker";
import { CHART_BGS, chartBackground, DEFAULT_CHART_BG } from "@/lib/chart-bg";

describe("shared chart background picker", () => {
  it("uses the first circle as the default chart background", () => {
    expect(DEFAULT_CHART_BG).toBe(CHART_BGS[0].id);
    expect(chartBackground(DEFAULT_CHART_BG).surface).toEqual({ "--chart-surface": "var(--chart-std)" });
  });

  it("offers the same four choices and reports the selected background", () => {
    const onChange = vi.fn();
    const view = render(<ChartBackgroundPicker value="" onChange={onChange} />);
    fireEvent.click(view.getByRole("button", { name: "Chart background colour" }));
    for (const name of ["Standard", "Cream", "Black", "#d1d4dc"]) {
      expect(view.getByRole("button", { name: `${name} chart background` })).toBeTruthy();
    }
    fireEvent.click(view.getByRole("button", { name: "#d1d4dc chart background" }));
    expect(onChange).toHaveBeenCalledWith("grey");
    expect(view.queryByRole("group", { name: "Chart background colours" })).toBeNull();
  });

  it("uses a readable chart palette and only changes the surface inside the frame", () => {
    expect(chartBackground("").surface).toEqual({ "--chart-surface": "var(--chart-std)" });
    expect(chartBackground("grey")).toMatchObject({ toneCls: "chart-tone-light", surface: { "--chart-surface": "#d1d4dc" } });
    expect(chartBackground("slate")).toMatchObject({ toneCls: "chart-tone-dark", surface: { "--chart-surface": "#000000" } });
  });
});
