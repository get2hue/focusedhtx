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
  it("opens a dense 5-minute chart on its newest candles at the same body width as the 10 and 15 minute candles", () => {
    const day = Array.from({ length: 144 }, (_, i) => ({ t: 1_800_000_000 + i * 300, o: 100, h: 102, l: 98, c: 101 }));
    const c = render(<TrioChart title="five" name="five" viewKey="five" timeframe={5} bars={day} empty="none" outline room="full" />).container;
    const edged = [...c.querySelectorAll("rect[data-edge]")];
    // Fewer candles than the day holds, each with a 5px body, a 1px edge and a 3px coloured centre.
    expect(edged.length).toBeGreaterThanOrEqual(12);
    expect(edged.length).toBeLessThan(day.length);
    edged.forEach(r => { expect(Number(r.getAttribute("width"))).toBe(5); expect(Number(r.nextElementSibling?.getAttribute("width"))).toBe(3); });
    // The same day in 15-minute candles fits whole, at the same or a wider body.
    const wide = render(<TrioChart title="q" name="q" viewKey="q" timeframe={15} bars={day.slice(0, 15)} empty="none" outline room="full" />).container.querySelectorAll("rect[data-edge]");
    expect(wide.length).toBe(15);
    wide.forEach(r => expect(Number(r.getAttribute("width"))).toBeGreaterThanOrEqual(5));
  });
});
