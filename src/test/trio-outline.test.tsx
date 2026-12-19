import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TrioChart } from "@/components/trio/TrioChart";
import { outlinedCandles } from "@/lib/chart-bg";

// The test browser has no ResizeObserver; the chart then keeps its starting width.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

// Ten wide-bodied candles, alternating up and down.
const bars = Array.from({ length: 10 }, (_, i) => ({ t: 1_800_000_000 + i * 900, o: 100 + (i % 2 ? 4 : 0), h: 106, l: 98, c: 100 + (i % 2 ? 0 : 4) }));
const chart = (outline: boolean, candles = bars) => render(<TrioChart title="t" name="n" viewKey="k" timeframe={15} bars={candles} empty="none" outline={outline} />).container;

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
  it("keeps a black border and a coloured centre on the tiniest candles", () => {
    const tiny = Array.from({ length: 200 }, (_, i) => ({ t: 1_800_000_000 + i * 120, o: 100, h: 102, l: 98, c: 100 }));
    const edged = chart(true, tiny).querySelectorAll("rect[data-edge]");
    expect(edged.length).toBe(tiny.length);
    edged.forEach((r) => {
      expect(Number(r.getAttribute("width"))).toBeGreaterThanOrEqual(3);
      expect(Number(r.getAttribute("height"))).toBeGreaterThanOrEqual(3);
      expect(Number(r.nextElementSibling?.getAttribute("width"))).toBeGreaterThanOrEqual(1);
      expect(Number(r.nextElementSibling?.getAttribute("height"))).toBeGreaterThanOrEqual(1);
    });
  });
  it("leaves the other charts' candles as they were", () => {
    const c = chart(false);
    expect(c.querySelectorAll("rect[data-edge]").length).toBe(0);
    expect(c.querySelectorAll(".fill-candle-edge").length).toBe(0);
  });
  it("outlines light backgrounds and restores the original candles on dark backgrounds", () => {
    expect(outlinedCandles(false, "")).toBe(true);
    expect(outlinedCandles(true, "grey")).toBe(true);
    expect(outlinedCandles(true, "")).toBe(false);
    expect(outlinedCandles(false, "slate")).toBe(false);
  });
  it("keeps dense 5-minute candles coloured rather than outline-dominated", () => {
    const dense = Array.from({ length: 78 }, (_, i) => ({ t: 1_800_000_000 + i * 300, o: 100, h: 102, l: 98, c: 101 }));
    const c = render(<TrioChart title="dense" name="dense" viewKey="dense" timeframe={5} bars={dense} empty="none" outline room="full" />).container;
    c.querySelectorAll("rect[data-edge]").forEach(r => {
      const body = r.nextElementSibling;
      expect(Number(body?.getAttribute("width"))).toBeGreaterThanOrEqual(2);
      expect(Number(r.getAttribute("width")) - Number(body?.getAttribute("width"))).toBeLessThanOrEqual(2);
    });
  });
  it("opens every timeframe on the whole session, including inverse charts", () => {
    for (const timeframe of [5, 10, 15, 30]) {
      for (const inverted of [false, true]) {
        const day = Array.from({ length: 390 / timeframe }, (_, i) => ({ t: 1_800_000_000 + i * timeframe * 60, o: 100, h: 102, l: 98, c: 101 }));
        const c = render(<TrioChart title="session" name="session" viewKey="session" timeframe={timeframe} bars={day} empty="none" outline room="full" invert={{ on: inverted, onToggle: () => {} }} />).container;
        const edged = [...c.querySelectorAll("rect[data-edge]")];
        expect(edged.length).toBe(day.length);
        expect(Number(edged[0]?.getAttribute("x"))).toBeGreaterThanOrEqual(0);
        expect(c.querySelector('button[aria-label="Reset chart"]')).toBeNull();
      }
    }
  });
});
