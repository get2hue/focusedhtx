import { describe, it, expect } from "vitest";
import { presets, resample, similarity, historyStats, resample4H } from "@/lib/sketch/patterns";
import { tickers } from "@/lib/sketch/universe";

describe("Sketch scanner rules", () => {
  it("keeps exactly 311 tickers in order", () => { expect(tickers).toHaveLength(311); expect(tickers.slice(0, 3)).toEqual(["SPY", "QQQ", "IWM"]); expect(tickers.at(-1)).toBe("FUTU"); expect(new Set(tickers).size).toBe(311); });
  it("creates all 12 presets with 10 spline steps per control segment", () => { expect(presets).toHaveLength(12); expect(presets[0]!.points).toHaveLength(141); expect(presets[0]!.points[0]).toEqual({ x: 0, y: .72 }); expect(presets[0]!.points.at(-1)).toEqual({ x: 1, y: .74 }); });
  it("resamples exactly 24, 40, or 64 points evenly over the drawing", () => { for (const n of [24, 40, 64]) { const s = resample([{ x: .2, y: 0 }, { x: .8, y: 1 }], n); expect(s).toHaveLength(n); expect(s[0]).toBeCloseTo(0); expect(s.at(-1)).toBeCloseTo(1); expect(s[1]).toBeCloseTo(1 / (n - 1)); } });
  it("gives a perfect match 100 regardless of price level or volatility size", () => { expect(similarity([0, 1, .5, 2], [100, 110, 105, 120])).toBeCloseTo(100); });
  it("does not qualify an inverted shape at the default 60 percent threshold", () => { expect(similarity([0, 1, 0, 1], [1, 0, 1, 0])).toBeLessThan(60); });
  it("handles flat prices without NaN", () => { expect(similarity([1, 1, 1], [5, 5, 5])).toBe(100); expect(Number.isFinite(similarity([0, 1, 2], [5, 5, 5]))).toBe(true); });
  it("excludes the current window and unavailable forward outcomes", () => { const c = Array.from({ length: 24 }, (_, i) => ({ time: i, close: i + 1 })); const stats = historyStats(c, c.map((p) => p.close), 24); expect(stats.count).toBe(0); expect(stats.averages).toEqual([null, null, null]); });
  it("computes exact historical forward returns and deduplicates overlapping events", () => { const c = Array.from({ length: 80 }, (_, i) => ({ time: i, close: i + 1 })); const stats = historyStats(c, [1, 2, 3, 4], 4); expect(stats.count).toBe(19); expect(stats.occurrences[0]!.returns[0]).toBeCloseTo(125); expect(stats.occurrences[0]!.returns[2]).toBeCloseTo(500); });
  it("resamples hourly closes within exchange-local session blocks, not across days", () => { const times = ["2026-06-01T13:30:00Z", "2026-06-01T14:30:00Z", "2026-06-01T17:30:00Z", "2026-06-02T13:30:00Z"]; expect(resample4H(times.map((t, i) => ({ time: Date.parse(t) / 1000, close: i + 1 }))).map((c) => c.close)).toEqual([2, 3, 4]); });
});
