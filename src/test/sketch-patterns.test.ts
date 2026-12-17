import { describe, it, expect } from "vitest";
import { presets, resample, similarity, historyStats, resample4H, candleFit, matchScore, legFit, pivots, bestWindow } from "@/lib/sketch/patterns";
import { tickers } from "@/lib/sketch/universe";
import { scanStats } from "@/lib/sketch/stats";

const flat = (close: number, time = 0) => ({ time, open: close, high: close, low: close, close });
/** How many times the line changes direction. */
const turns = (name: string) => { const p = presets.find((x) => x.name === name)!.points; let n = 0; for (let i = 1; i < p.length - 1; i++) if ((p[i]!.y - p[i - 1]!.y) * (p[i + 1]!.y - p[i]!.y) < 0) n++; return n; };
const shape = (name: string) => presets.find((x) => x.name === name)!;

describe("Sketch scanner rules", () => {
  it("keeps exactly 311 tickers in order", () => { expect(tickers).toHaveLength(311); expect(tickers.slice(0, 3)).toEqual(["SPY", "QQQ", "IWM"]); expect(tickers.at(-1)).toBe("FUTU"); expect(new Set(tickers).size).toBe(311); });
  it("keeps 12 presets, the ten on the reference sheet first", () => { expect(presets.map((p) => p.name)).toEqual(["Head and Shoulders", "Cup and Handle", "Double Top", "Double Bottom", "Triangle", "Flag", "Wedge", "Pennant", "Ascending Triangle", "Descending Triangle", "Inverse Head and Shoulders", "Bear Flag"]); for (const p of presets) for (const q of [...p.points, ...p.lines.flat(), ...p.arrow]) { expect(q.x).toBeGreaterThanOrEqual(0); expect(q.x).toBeLessThanOrEqual(1); expect(q.y).toBeGreaterThanOrEqual(0); expect(q.y).toBeLessThanOrEqual(1); } });
  it("draws the reference shapes at real-chart proportions: sharp peaks, the head well above both shoulders, few swings, two equal tops and bottoms", () => {
    const hs = shape("Head and Shoulders").points; expect(hs).toHaveLength(7); expect(hs[3]!.y).toBeGreaterThan(hs[1]!.y); expect(hs[5]!.y).toBeGreaterThan(hs[4]!.y); expect(hs[1]!.y).toBeLessThan(.6); expect(shape("Head and Shoulders").breakout).toBe("down");
    const dt = shape("Double Top").points; expect(dt[1]!.y).toBeCloseTo(dt[3]!.y); expect(dt[2]!.y).toBeLessThan(dt[1]!.y); expect(shape("Double Top").breakout).toBe("down");
    const db = shape("Double Bottom").points; expect(db[1]!.y).toBeCloseTo(db[3]!.y); expect(shape("Double Bottom").breakout).toBe("up");
    expect(turns("Flag")).toBe(6); expect(turns("Ascending Triangle")).toBe(6); expect(turns("Triangle")).toBe(4); expect(turns("Cup and Handle")).toBe(2);
  });
  it("frames triangles with their trendlines: flat top when ascending, flat floor when descending", () => { const a = shape("Ascending Triangle").lines, d = shape("Descending Triangle").lines; expect(a[0]![0].y).toBeCloseTo(a[0]![1].y); expect(a[1]![1].y).toBeGreaterThan(a[1]![0].y); expect(d[1]![0].y).toBeCloseTo(d[1]![1].y); expect(d[0]![1].y).toBeLessThan(d[0]![0].y); expect(shape("Ascending Triangle").breakout).toBe("up"); expect(shape("Descending Triangle").breakout).toBe("down"); });
  it("mirrors the inverse patterns", () => { const hs = shape("Head and Shoulders").points, inv = shape("Inverse Head and Shoulders").points; expect(inv[3]!.y).toBeLessThan(inv[1]!.y); expect(inv).toHaveLength(hs.length); expect(shape("Inverse Head and Shoulders").breakout).toBe("up"); expect(shape("Bear Flag").breakout).toBe("down"); });
  it("scores candles as well as the closing line", () => {
    const target = [0, 1, 0, 1, 0, 1];
    const line = target.map((v, i) => flat(100 + v * 10, i));
    expect(matchScore(target, line)).toBeCloseTo(100);
    // Same closes, but the wicks run the other way: the candle chart no longer looks like the shape.
    const wicked = target.map((v, i) => ({ time: i, open: 100 + v * 10, close: 100 + v * 10, high: v ? 110 : 140, low: v ? 60 : 100 }));
    expect(similarity(target, wicked.map((c) => c.close))).toBeCloseTo(100);
    expect(candleFit(target, wicked)).toBeLessThan(80);
    expect(matchScore(target, wicked)).toBeLessThan(matchScore(target, line));
  });
  it("finds the turns of a shape and ignores wiggles under a tenth of its height", () => { expect(pivots([0, 5, 10, 9.5, 10, 4, 8, 0])).toEqual([0, 2, 5, 6, 7]); expect(pivots([1, 2, 3, 4])).toEqual([0, 3]); });
  it("does not list a chart that is missing a swing, however alike it looks", () => {
    // A double top: up, a dip between two equal highs, down. The lookalike rises and falls but never dips in between.
    const target = resample(shape("Double Top").points, 24), real = target.map((v, i) => flat(50 + v * 20, i));
    const dome = target.map((_, i) => flat(50 + 20 * Math.sin(Math.PI * i / 23) + (i === 23 ? 4 : 0), i));
    expect(matchScore(target, real)).toBeCloseTo(100);
    expect(similarity(target, dome.map((c) => c.close))).toBeGreaterThan(80);
    expect(legFit(target, dome)).toBeLessThan(50);
    expect(matchScore(target, dome)).toBeLessThan(80);
  });
  it("drops a chart whose latest price is far from where the shape ends", () => { const target = resample(shape("Flag").points, 40), real = target.map((v, i) => flat(50 + v * 20, i)); const failed = real.map((c, i) => (i === 39 ? flat(50, i) : c)); expect(matchScore(target, real)).toBeCloseTo(100); expect(matchScore(target, failed)).toBeLessThan(80); });
  it("tries the latest stretch a little shorter and longer than the chosen length", () => { const pts = shape("Head and Shoulders").points, slow = resample(pts, 50).map((v, i) => flat(50 + v * 20, 100 + i)); const lead = Array.from({ length: 30 }, (_, i) => flat(90 - i, i)); const best = bestWindow(pts, [...lead, ...slow], 40)!; expect(best.candles).toHaveLength(50); expect(best.score).toBeCloseTo(100); expect(bestWindow(pts, slow.slice(0, 20), 40)).toBeNull(); });
  it("resamples exactly 24, 40, or 64 points evenly over the drawing", () => { for (const n of [24, 40, 64]) { const s = resample([{ x: .2, y: 0 }, { x: .8, y: 1 }], n); expect(s).toHaveLength(n); expect(s[0]).toBeCloseTo(0); expect(s.at(-1)).toBeCloseTo(1); expect(s[1]).toBeCloseTo(1 / (n - 1)); } });
  it("gives a perfect match 100 regardless of price level or volatility size", () => { expect(similarity([0, 1, .5, 2], [100, 110, 105, 120])).toBeCloseTo(100); });
  it("does not qualify an inverted shape at the default 60 percent threshold", () => { expect(similarity([0, 1, 0, 1], [1, 0, 1, 0])).toBeLessThan(60); });
  it("handles flat prices without NaN", () => { expect(similarity([1, 1, 1], [5, 5, 5])).toBe(100); expect(Number.isFinite(similarity([0, 1, 2], [5, 5, 5]))).toBe(true); });
  it("excludes the current window and unavailable forward outcomes", () => { const c = Array.from({ length: 24 }, (_, i) => flat(i + 1, i)); const stats = historyStats(c, c.map((p) => p.close), 24); expect(stats.count).toBe(0); expect(stats.averages).toEqual([null, null, null]); });
  it("computes exact historical forward returns and deduplicates overlapping events", () => { const c = Array.from({ length: 80 }, (_, i) => flat(i + 1, i)); const stats = historyStats(c, [1, 2, 3, 4], 4); expect(stats.count).toBe(19); expect(stats.occurrences[0]!.returns[0]).toBeCloseTo(125); expect(stats.occurrences[0]!.returns[2]).toBeCloseTo(500); });
  it("resamples hourly closes within exchange-local session blocks, not across days", () => { const times = ["2026-06-01T13:30:00Z", "2026-06-01T14:30:00Z", "2026-06-01T17:30:00Z", "2026-06-02T13:30:00Z"]; const bars = resample4H([{ time: 1780320600, open: 10, high: 12, low: 9, close: 11 }, { time: 1780324200, open: 11, high: 15, low: 8, close: 14 }]); expect(bars).toEqual([{ time: 1780324200, open: 10, high: 15, low: 8, close: 14 }]); expect(resample4H(times.map((t, i) => flat(i + 1, Date.parse(t) / 1000))).map((c) => c.close)).toEqual([2, 3, 4]); });
  it("sums up scan runs, match counts and what was saved or dismissed, strict scans apart from looser ones", () => {
    const scans = [{ id: "a", threshold: 80, matches: 4, status: "done" }, { id: "b", threshold: 85, matches: 0, status: "stopped" }, { id: "c", threshold: 60, matches: 100, status: "done" }, { id: "d", threshold: 80, matches: 9, status: "running" }];
    const marks = [{ scan_id: "a", verdict: "saved", score: 90 }, { scan_id: "a", verdict: "saved", score: 84 }, { scan_id: "a", verdict: "dismissed", score: 81 }, { scan_id: "c", verdict: "saved", score: 70 }, { scan_id: "c", verdict: "dismissed", score: 62 }, { scan_id: "c", verdict: "dismissed", score: 64 }, { scan_id: "c", verdict: "dismissed", score: 66 }, { scan_id: "d", verdict: "saved", score: 99 }];
    const s = scanStats(scans, marks);
    expect(s.strict).toMatchObject({ runs: 2, matches: 4, perRun: 2, empty: 1, saved: 2, dismissed: 1, savedScore: 87, dismissedScore: 81 }); expect(s.strict.saveRate).toBeCloseTo(66.67, 1);
    expect(s.loose).toMatchObject({ runs: 1, matches: 100, perRun: 100, empty: 0, saved: 1, dismissed: 3, saveRate: 25 });
    expect(s.all.runs).toBe(3); expect(scanStats([], []).all).toMatchObject({ runs: 0, perRun: null, saveRate: null, savedScore: null });
  });
});
