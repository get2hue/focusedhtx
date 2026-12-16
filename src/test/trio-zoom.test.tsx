import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TrioChart } from "@/components/trio/TrioChart";

// The test browser has no ResizeObserver; the chart then keeps its starting width.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const bars = (count: number) => Array.from({ length: count }, (_, i) => ({ t: 1_800_000_000 + i * 300, o: 100 + (i % 3), h: 106, l: 98, c: 101 + (i % 3) }));
const chart = (timeframe: number, count: number) => <TrioChart title="SPY Focused" name="SPY Focused" viewKey="SPY" timeframe={timeframe} bars={bars(count)} empty="none" />;

describe("Combined chart zoom", () => {
  it("stays zoomed when the candle size changes, and Reset still returns to the whole chart", () => {
    const view = render(chart(5, 80));
    fireEvent.click(view.getByRole("button", { name: "Zoom locked" }));
    fireEvent.click(view.getByRole("button", { name: "Zoom chart in" }));
    expect(view.getByRole("button", { name: "Reset chart" })).toBeVisible();

    view.rerender(chart(15, 26));
    expect(view.getByRole("button", { name: "Reset chart" })).toBeVisible();
    expect(view.getByRole("button", { name: "Zoom chart out" })).toBeEnabled();

    fireEvent.click(view.getByRole("button", { name: "Reset chart" }));
    expect(view.queryByRole("button", { name: "Reset chart" })).not.toBeInTheDocument();
  });
});
