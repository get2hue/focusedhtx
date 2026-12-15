import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TrioChart } from "@/components/trio/TrioChart";

// The test browser has no ResizeObserver; the chart then keeps its starting width.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

// Ten wide-bodied candles, alternating up and down.
const bars = Array.from({ length: 10 }, (_, i) => ({ t: 1_800_000_000 + i * 900, o: 100 + (i % 2 ? 4 : 0), h: 106, l: 98, c: 100 + (i % 2 ? 0 : 4) }));
const chart = (outline: boolean) => render(<TrioChart title="t" name="n" viewKey="k" bars={bars} empty="none" outline={outline} />).container;

describe("candle outline (the Focused chart)", () => {
  it("draws borders and wicks in the outline colour", () => {
    const c = chart(true), edged = c.querySelectorAll("rect[data-edge]");
    expect(edged.length).toBe(bars.length);
    edged.forEach((r) => {
      expect(r.getAttribute("class")).toBe("fill-candle-edge");
      expect(r.previousElementSibling?.getAttribute("class")).toBe("fill-candle-edge"); // the wick
      expect(r.nextElementSibling?.getAttribute("class")).toBeNull(); // the body keeps the candle's own colour inside
    });
  });
  it("leaves the other charts' candles as they were", () => {
    const c = chart(false);
    expect(c.querySelectorAll("rect[data-edge]").length).toBe(0);
    expect(c.querySelectorAll(".fill-candle-edge").length).toBe(0);
  });
});
