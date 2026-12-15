import { describe, expect, it } from "vitest";
import { chartFrame, spreadLabels } from "@/lib/matty/chart-scale";

const bars = [{ h: 102, l: 100 }, { h: 104, l: 101 }, { h: 103, l: 99 }];

describe("Matty chart scale", () => {
  it("a far target does not flatten the candles; it is pinned to the edge", () => {
    const f = chartFrame(bars, [{ key: "t1", p: 160 }, { key: "stop", p: 60 }, { key: "in", p: 104.5 }]);
    expect(f.off).toEqual({ t1: "above", stop: "below" });
    // candles span 99–104; they keep at least half of the picture's height
    expect((104 - 99) / (f.hi - f.lo)).toBeGreaterThan(0.5);
    expect(f.hi).toBeGreaterThan(104.5);
    expect(f.lo).toBeLessThan(99);
  });
  it("a nearby line widens the scale so it is drawn in place", () => {
    const f = chartFrame(bars, [{ key: "t1", p: 105.5 }]);
    expect(f.off).toEqual({});
    expect(f.hi).toBeGreaterThan(105.5);
  });
  it("price tags never overlap and stay inside the chart", () => {
    const out = spreadLabels([100, 101, 102, 298, 299], 14, 10, 300);
    const sorted = out.slice().sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]! - sorted[i - 1]!).toBeGreaterThanOrEqual(14);
    expect(Math.min(...out)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...out)).toBeLessThanOrEqual(300);
    // order is kept
    expect(out[0]!).toBeLessThan(out[1]!);
    expect(out[3]!).toBeLessThan(out[4]!);
  });
});
