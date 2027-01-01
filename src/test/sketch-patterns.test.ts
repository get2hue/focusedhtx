import { describe, it, expect } from "vitest";
import real from "./fixtures/sketch-real-charts.json";
import { detect } from "@/lib/sketch/rules";
import { ruleOf, presets, resample, similarity, historyStats, resample4H, candleFit, matchScore, legFit, pivots, bestWindow, zigzag, shapeOf, findFit, findPattern, windowOf, type Point } from "@/lib/sketch/patterns";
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
  /** A chart that walks through the given turns (candle index, price), with small candles around each close. */
  const chart = (turns: [number, number][], wick = .3) => { const out = []; for (let k = 1; k < turns.length; k++) { const [i0, p0] = turns[k - 1]!, [i1, p1] = turns[k]!; for (let i = k === 1 ? i0 : i0 + 1; i <= i1; i++) { const c = p0 + (p1 - p0) * (i - i0) / (i1 - i0); out.push({ time: i, open: c, high: c + wick, low: c - wick, close: c }); } } return out; };
  it("reads a chart as swings: a turn counts once price has come back the swing size", () => { const z = zigzag(chart([[0, 100], [10, 120], [20, 105], [30, 125]]), 5); expect(z.map((p) => [p.i, p.high])).toEqual([[0, false], [10, true], [20, false], [30, true]]); expect(zigzag(chart([[0, 100], [10, 120], [20, 118], [30, 125]]), 5)).toHaveLength(2); });
  it("finds a pattern on the chart's own swings whatever length it took, and lays the shape on its prices", () => {
    // A double top that took 60 candles after a long unrelated run-up: two equal highs, a dip between, price now falling.
    const c = chart([[0, 60], [40, 80], [60, 100], [75, 120], [88, 113], [100, 120], [110, 104]]), fit = findFit(shapeOf(shape("Double Top").points), c)!;
    expect(fit.score).toBeGreaterThan(80); expect(fit.end).toBe(110); expect(fit.turns.slice(1, 4)).toEqual([75, 88, 100]);
    // The run-up is cut where it passes the shape's first point, not taken from its far-off start.
    expect(fit.start).toBeGreaterThan(40); expect(fit.line).toHaveLength(fit.end - fit.start + 1); expect(fit.line.at(-1)!).toBeCloseTo(104, -1);
    const w = windowOf(c, fit); expect(w.candles.at(-1)!.time).toBe(110); expect(w.turns[1]! - w.pad).toBe(75 - fit.start);
  });
  it("does not match a chart with a swing missing or a swing too many", () => {
    const dt = shapeOf(shape("Double Top").points);
    // One top only: up and straight back down.
    expect(findFit(dt, chart([[0, 80], [40, 100], [70, 120], [110, 104]]))?.score ?? 0).toBeLessThan(80);
    // Three tops where the shape has two.
    expect(findFit(dt, chart([[0, 80], [30, 100], [50, 120], [60, 113], [70, 120], [80, 113], [90, 120], [110, 104]]))?.score ?? 0).toBeLessThan(80);
    // Second top far above the first: the turns are there but not at the shape's heights.
    expect(findFit(dt, chart([[0, 60], [40, 80], [60, 100], [75, 110], [88, 106], [100, 135], [110, 120]]))?.score ?? 0).toBeLessThan(80);
  });
  it("uses the closing-line comparison for a one-leg drawing, which has no turns to pair", () => { const line: Point[] = [{ x: 0, y: 0 }, { x: 1, y: 1 }], c = Array.from({ length: 60 }, (_, i) => flat(50 + i, i)); const fit = findPattern(line, c)!; expect(fit.score).toBeCloseTo(100); expect(fit.end - fit.start + 1).toBe(40); });

  // ---- The 12 presets are found by their own rules ----
  const find = (name: string, c: ReturnType<typeof chart>) => findPattern(shape(name).points, c)?.score ?? 0;
  it("gives every preset its own rules, and a drawing of the user's own none", () => { for (const p of presets) expect(ruleOf(p.points), p.name).not.toBeNull(); expect(ruleOf(shape("Double Bottom").points)).toEqual(["doubleTop", true]); expect(ruleOf(shape("Double Top").points.map((q, i) => (i === 2 ? { ...q, y: q.y + .05 } : q)))).toBeNull(); expect(ruleOf([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBeNull(); });
  // A double top: a run-up, two highs at 120 with a dip to 113 between them, price now back at the dip.
  const doubleTop: [number, number][] = [[0, 80], [30, 95], [55, 120], [68, 113], [80, 120], [88, 113.5]];
  it("finds a double top whose price is at the neckline, and draws it on the chart's own turns with its neckline", () => {
    const c = chart(doubleTop), fit = findPattern(shape("Double Top").points, c)!;
    expect(fit.score).toBeGreaterThanOrEqual(80); expect(fit.end).toBe(88); expect(fit.turns.slice(1, 4)).toEqual([55, 68, 80]);
    expect(fit.line).toHaveLength(fit.end - fit.start + 1); expect(fit.line.at(-1)!).toBeCloseTo(113.5, 1);
    const [a, p, b, q] = fit.lines![0]!; expect([a, b]).toEqual([55, 88]); expect(p).toBeCloseTo(112.7, 1); expect(q).toBeCloseTo(p);
    const w = windowOf(c, fit); expect(w.lines[0]![0]).toBe(55 - fit.start + w.pad);
  });
  it("does not list a double top with unequal tops, one top, no run-up, or one that broke down long ago", () => {
    expect(find("Double Top", chart([[0, 80], [30, 95], [55, 120], [68, 113], [80, 127], [88, 114]]))).toBe(0);
    expect(find("Double Top", chart([[0, 80], [40, 100], [70, 120], [88, 113.5]]))).toBe(0);
    expect(find("Double Top", chart([[0, 117], [30, 116], [55, 120], [68, 113], [80, 120], [88, 113.5]]))).toBe(0);
    expect(find("Double Top", chart([[0, 80], [30, 95], [55, 120], [68, 113], [80, 120], [88, 113], [110, 96]]))).toBe(0);
    // Still sitting at the second top: nothing to act on yet.
    expect(find("Double Top", chart([[0, 80], [30, 95], [55, 120], [68, 113], [80, 120], [83, 119]]))).toBe(0);
  });
  it("finds the mirror images with the same rules: a double bottom is a double top upside down", () => { const c = chart(doubleTop.map(([i, p]): [number, number] => [i, 200 - p])); expect(find("Double Bottom", c)).toBeGreaterThanOrEqual(80); expect(find("Double Top", c)).toBe(0); expect(find("Double Bottom", chart(doubleTop))).toBe(0); });
  it("matches in percent terms, so a pattern on a low-priced stock counts the same", () => { expect(find("Double Top", chart(doubleTop.map(([i, p]): [number, number] => [i, p / 10]), .03))).toBeGreaterThanOrEqual(80); });
  it("needs the head clearly above two level shoulders for a head and shoulders", () => {
    const hs: [number, number][] = [[0, 90], [20, 110], [30, 102], [45, 122], [60, 102], [70, 110], [77, 103]];
    expect(find("Head and Shoulders", chart(hs))).toBeGreaterThanOrEqual(80);
    expect(find("Inverse Head and Shoulders", chart(hs.map(([i, p]): [number, number] => [i, 220 - p])))).toBeGreaterThanOrEqual(80);
    // The middle high is the lowest of the three, or the right shoulder stands as high as the head.
    expect(find("Head and Shoulders", chart([[0, 90], [20, 116], [30, 102], [45, 112], [60, 102], [70, 116], [77, 103]]))).toBe(0);
    expect(find("Head and Shoulders", chart([[0, 90], [20, 110], [30, 102], [45, 122], [60, 102], [70, 121], [77, 103]]))).toBe(0);
  });
  it("needs a flat top over rising lows for an ascending triangle: a plain uptrend with rising highs is not one", () => {
    const tri: [number, number][] = [[0, 80], [20, 110], [30, 98], [40, 110], [48, 102], [56, 110], [62, 105], [67, 109]];
    expect(find("Ascending Triangle", chart(tri))).toBeGreaterThanOrEqual(80);
    expect(find("Descending Triangle", chart(tri.map(([i, p]): [number, number] => [i, 200 - p])))).toBeGreaterThanOrEqual(80);
    expect(find("Ascending Triangle", chart([[0, 80], [20, 110], [30, 98], [40, 114], [48, 104], [56, 119], [62, 110], [67, 118]]))).toBe(0);
  });
  it("needs a sharp move and a shallow, parallel pullback for a flag", () => {
    expect(find("Flag", chart([[0, 80], [15, 110], [20, 104], [25, 108], [30, 102], [35, 106], [40, 100], [44, 103]]))).toBeGreaterThanOrEqual(80);
    expect(find("Bear Flag", chart([[0, 120], [15, 90], [20, 96], [25, 92], [30, 98], [35, 94], [40, 100], [44, 97]]))).toBeGreaterThanOrEqual(80);
    // A pullback that gives back most of the move is not a flag.
    expect(find("Flag", chart([[0, 80], [15, 110], [20, 98], [25, 104], [30, 91], [35, 97], [40, 84], [44, 88]]))).toBe(0);
  });
  it("needs a rounded base and a small handle for a cup and handle: a V-shaped drop and recovery is not one", () => {
    const bowl = Array.from({ length: 41 }, (_, i): [number, number] => [i, 100 - 20 * Math.sin(Math.PI * i / 40)]);
    expect(find("Cup and Handle", chart([...bowl, [46, 96], [49, 98]]))).toBeGreaterThanOrEqual(80);
    expect(find("Cup and Handle", chart([[0, 100], [20, 80], [40, 100], [46, 96], [49, 98]]))).toBe(0);
    // A handle that falls back into the lower half of the cup.
    expect(find("Cup and Handle", chart([...bowl, [50, 86], [53, 88]]))).toBe(0);
  });
  it("counts the earlier times the same chart made the pattern, once each, with what followed", () => {
    const first = chart([...doubleTop, [120, 95]]), c = [...first, ...chart([[120, 95], [150, 110], [175, 138], [188, 130], [200, 138], [208, 130.5]]).slice(1)];
    const now = findPattern(shape("Double Top").points, c)!, stats = historyStats(c, shape("Double Top").points, now.start);
    expect(now.end).toBe(208); expect(stats.count).toBe(1); const o = stats.occurrences[0]!; expect(o.end).toBeGreaterThanOrEqual(84); expect(o.end).toBeLessThanOrEqual(92);
    expect(o.returns[0]!).toBeLessThan(0); expect(o.fit.lines![0]![0]).toBe(55); expect(historyStats(first.slice(0, 40), shape("Double Top").points).count).toBe(0);
  });
  // ---- Real weekly and monthly charts (Yahoo history as of Dec 31, the last 200 candles of each) ----
  const candlesOf = (key: keyof typeof real) => real[key].map((r) => ({ time: r[0]!, open: r[1]!, high: r[2]!, low: r[3]!, close: r[4]! }));
  const named = (key: keyof typeof real, min = 80) => presets.filter((p) => (findPattern(p.points, candlesOf(key))?.score ?? 0) >= min).map((p) => p.name);
  it("catches the patterns on real higher-timeframe charts", () => {
    expect(named("CLSK:Weekly", 75)).toEqual(["Double Top"]); expect(named("PG:Weekly")).toEqual(["Cup and Handle"]);
    expect(named("BABA:Weekly")).toEqual(["Head and Shoulders"]); expect(named("GLD:Monthly")).toEqual(["Flag"]); expect(named("XLK:Daily")).toEqual(["Bear Flag"]);
  });
  it("lists nothing on the real monthly uptrends the old matcher called ascending triangles", () => { for (const key of ["COST:Monthly", "META:Monthly", "CME:Monthly"] as const) expect(named(key, 1), key).toEqual([]); });
  it("reads only the latest candles, and needs enough of them", () => { expect(detect("doubleTop", candlesOf("CLSK:Weekly").slice(0, 15))).toBeNull(); const c = candlesOf("CLSK:Weekly"), hit = detect("doubleTop", c)!; expect(hit.end).toBe(c.length - 1); expect(hit.turns.at(-1)![1]).toBeCloseTo(c.at(-1)!.close, 2); });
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
