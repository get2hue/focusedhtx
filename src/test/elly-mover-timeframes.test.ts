import { expect, it } from "vitest";
import { alignedDir, copiedHistories, feedSymbol, lineRange, liftAligned, MOVER_HISTORY, moverHistory, moverLineScale, moverLineValues, trendOf, withLive } from "@/lib/elly/mover-timeframes";

// 15 regular sessions of hourly bars (09:30 … 15:30 ET, December = UTC-5), closes counting up from 1.
const DAY0 = Date.UTC(2026, 10, 16, 14, 30) / 1000;
const bars = Array.from({ length: 15 }, (_, d) => Array.from({ length: 7 }, (_, h) => {
  const c = d * 7 + h + 1;
  return { t: DAY0 + d * 86400 + h * 3600, o: c, h: c, l: c, c };
})).flat();

it("the 1hr chart reaches back about two weeks of hourly closes, not just today", () => {
  const { h1 } = moverHistory(bars);
  expect(h1).toHaveLength(MOVER_HISTORY.hourBars);
  expect(h1[0]).toBe(105 - 70 + 1);
  expect(h1.at(-1)).toBe(105);
});

it("the 4hr chart has two closes per session across the whole history", () => {
  const { h4 } = moverHistory(bars);
  expect(h4).toHaveLength(30);
  expect(h4.slice(0, 4)).toEqual([4, 7, 11, 14]);
});

it("the last point follows the live price", () => {
  expect(withLive([1, 2, 3], 9)).toEqual([1, 2, 9]);
  expect(withLive([], 9)).toEqual([]);
});

it("mini lines use percentage moves from their own starting price", () => {
  for (const values of [moverLineValues([100, 110, 90]), moverLineValues([10, 11, 9])]) {
    expect(values[0]).toBe(0);
    expect(values[1]).toBeCloseTo(10);
    expect(values[2]).toBeCloseTo(-10);
  }
  expect(moverLineValues([])).toEqual([]);
});

it("each chart is fitted to its own line, so one ticker's big move never flattens another's", () => {
  const small = moverLineScale([100, 101]), big = moverLineScale([100, 110]);
  expect(small.hi).toBeLessThan(2);
  expect(big.hi).toBeCloseTo(11.2);
  // Each line reaches the top of its own box.
  expect((1 - small.lo) / (small.hi - small.lo)).toBeGreaterThan(0.85);
  expect((10 - big.lo) / (big.hi - big.lo)).toBeGreaterThan(0.85);
  // A move under 1% is not stretched to the whole box.
  const tiny = moverLineScale([100, 100.1]);
  expect(tiny.hi - tiny.lo).toBeGreaterThan(1);
});

it("prints the highest and lowest price of the line it draws", () => {
  expect(lineRange([322.29, 294.94, 277.59, 277.71])).toEqual({ hi: 322.29, lo: 277.59 });
  expect(lineRange([])).toBeNull();
});

it("reads the ticker a feed carries, to refuse another ticker's prices", () => {
  expect(feedSymbol({ chart: { result: [{ meta: { symbol: "cdns" } }] } })).toBe("CDNS");
  expect(feedSymbol({ chart: { result: [{}] } })).toBeNull();
  expect(feedSymbol(undefined)).toBeNull();
});

it("flags tickers whose hourly prices are a copy of another ticker's", () => {
  const h = (h1: number[]) => ({ m15: [], today: [], h1, h4: [] });
  const own = [10, 11, 12, 11, 10, 9], other = [300, 305, 301, 298, 290, 280];
  expect(copiedHistories(new Map([["CDNS", h(other)], ["SNPS", h([...other])], ["RGTI", h(own)]])).sort()).toEqual(["CDNS", "SNPS"]);
  // Moving alike is not a copy: same shape at other prices stays.
  expect(copiedHistories(new Map([["CDNS", h(other)], ["SNPS", h(other.map((p) => p * 1.5))]]))).toEqual([]);
});

const rising = Array.from({ length: 20 }, (_, i) => 100 + i), falling = [...rising].reverse();
// Climbed, then dropped back under its average while the average still points up: neither.
const mixed = [...rising, 108];

it("each timeframe's own line decides its colour: bullish, bearish or neither", () => {
  expect(trendOf(rising)).toBe("UP");
  expect(trendOf(falling)).toBe("DOWN");
  expect(trendOf(mixed)).toBe("FLAT");
  expect(trendOf([1, 2])).toBe("FLAT");
});

it("15-minute closes are kept beside the hourly ones", () => {
  const m15 = Array.from({ length: 100 }, (_, i) => ({ t: DAY0 + i * 900, o: i, h: i, l: i, c: i }));
  expect(moverHistory(bars, m15).m15).toHaveLength(MOVER_HISTORY.m15Bars);
  expect(moverHistory(bars, m15).m15.at(-1)).toBe(99);
});

it("all three timeframes the same colour, bullish or bearish, makes a top setup; mixed rows stay listed below", () => {
  expect(alignedDir({ m15: "UP", h1: "UP", h4: "UP" })).toBe("LONG");
  expect(alignedDir({ m15: "DOWN", h1: "DOWN", h4: "DOWN" })).toBe("SHORT");
  expect(alignedDir({ m15: "FLAT", h1: "UP", h4: "UP" })).toBeNull();
  expect(alignedDir({ m15: "FLAT", h1: "FLAT", h4: "FLAT" })).toBeNull();
  const rows = [{ symbol: "A", dir: "LONG" as const }, { symbol: "B", dir: "LONG" as const }, { symbol: "C", dir: "SHORT" as const }, { symbol: "D", dir: "LONG" as const }];
  const all = (t: "UP" | "DOWN") => ({ m15: t, h1: t, h4: t });
  const trends = { A: { m15: "FLAT" as const, h1: "UP" as const, h4: "UP" as const }, B: all("DOWN"), C: all("DOWN"), D: all("UP") };
  expect(liftAligned(rows, (s) => trends[s as keyof typeof trends]).map((r) => r.symbol)).toEqual(["B", "C", "D", "A"]);
});

it("draws the 15min line from the newest session's opening price only", () => {
  // Two sessions of 15-minute bars: yesterday 100..125, today opening at 200 and closing 201, 202, 203.
  const open = (day: number) => Date.UTC(2026, 11, day, 14, 30) / 1000;
  const yesterday = Array.from({ length: 26 }, (_, i) => ({ t: open(8) + i * 900, o: 100 + i, h: 100 + i, l: 100 + i, c: 100 + i }));
  const today = [201, 202, 203].map((c, i) => ({ t: open(9) + i * 900, o: c - 1, h: c, l: c - 1, c }));
  const h = moverHistory([], [...yesterday, ...today]);
  expect(h.today).toEqual([200, 201, 202, 203]);
  // The trend still reads the longer history, so the colour is meaningful minutes after the open.
  expect(h.m15).toHaveLength(29);
});
