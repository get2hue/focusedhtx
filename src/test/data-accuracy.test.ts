import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard is one standalone HTML file, so the rules are read straight out of it.
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*DESPIKE_START*/")[1]?.split("/*DESPIKE_END*/")[0] ?? "";
type Bar = { dateKey: string; open: number; high: number; low: number; close: number; session?: string };
type Analysis = { todayDate: string; lastTs: number; lastPrice: number; dayHigh: number; dayLow: number; priorClose: number };
type Exchange = { dateKey: string; dayHigh: number; dayLow: number; previousClose: number; price: number };
type Now = { weekday: string; minOfDay: number; dateKey: string; unix: number };
const { despikeBars, verifyAgainstExchange, clampToExchange, extendToExchange } = new Function(
  `${source}; return { despikeBars, verifyAgainstExchange, clampToExchange, extendToExchange };`,
)() as {
  extendToExchange: (bars: Bar[], meta: Exchange | null) => number;
  clampToExchange: (bars: Bar[], meta: Exchange | null) => number;
  despikeBars: (bars: Bar[]) => Bar[];
  verifyAgainstExchange: (a: Analysis, meta: Exchange | null, now: Now) => string[];
};

const bar = (open: number, high: number, low: number, close: number): Bar => ({ dateKey: "2026-11-27", open, high, low, close });

describe("bad prints", () => {
  it("pulls a stray wick back to the candle body", () => {
    const bars = despikeBars([bar(728.3, 728.4, 728.2, 728.35), bar(728.35, 728.4, 694.23, 728.35), bar(718.2, 760.07, 718.2, 718.25)]);
    expect(bars[1]?.low).toBe(728.35);
    expect(bars[2]?.high).toBe(718.25);
  });

  it("leaves normal candles untouched", () => {
    const bars = despikeBars([bar(725.86, 726.09, 724.72, 725.2), bar(725.22, 725.28, 724.31, 724.72)]);
    expect(bars).toEqual([bar(725.86, 726.09, 724.72, 725.2), bar(725.22, 725.28, 724.31, 724.72)]);
  });
});

describe("accuracy check against the exchange", () => {
  const a: Analysis = { todayDate: "2026-11-30", lastTs: 1_796_060_000, lastPrice: 733.1, dayHigh: 735.74, dayLow: 728.83, priorClose: 728.3 };
  const exchange: Exchange = { dateKey: "2026-11-30", dayHigh: 735.74, dayLow: 728.83, previousClose: 728.32, price: 733.08 };
  const open: Now = { weekday: "Mon", minOfDay: 12 * 60, dateKey: "2026-11-30", unix: 1_796_060_060 };

  it("passes when the numbers line up", () => {
    expect(verifyAgainstExchange(a, exchange, open)).toEqual([]);
  });

  it("flags a day low that differs from the exchange", () => {
    expect(verifyAgainstExchange({ ...a, dayLow: 694.23 }, exchange, open)).toHaveLength(1);
  });

  it("flags prices that stop arriving while the market is open", () => {
    expect(verifyAgainstExchange(a, exchange, { ...open, unix: a.lastTs + 21 * 60 })).toContain("prices are lagging");
    expect(verifyAgainstExchange({ ...a, todayDate: "2026-11-27" }, null, open)).toContain("no prices for today yet");
  });
});

describe("automatic fix against the exchange's day range", () => {
  const exchange: Exchange = { dateKey: "2026-11-30", dayHigh: 140.2, dayLow: 138.59, previousClose: 139, price: 139.5 };
  const today = (open: number, high: number, low: number, close: number): Bar => ({ dateKey: "2026-11-30", session: "regular", open, high, low, close });

  it("pulls a print below the official low back to it", () => {
    const bars = [today(139.1, 139.3, 137.72, 139.0), today(139.0, 139.4, 138.9, 139.2)];
    expect(clampToExchange(bars, exchange)).toBe(1);
    expect(bars[0]?.low).toBe(138.59);
    expect(bars[1]).toEqual(today(139.0, 139.4, 138.9, 139.2));
  });

  it("leaves other days and premarket bars alone", () => {
    const bars: Bar[] = [{ ...today(139, 139.2, 137, 139), session: "premarket" }, { ...today(139, 139.2, 137, 139), dateKey: "2026-11-27" }];
    expect(clampToExchange(bars, exchange)).toBe(0);
  });
});

describe("candles that missed the day's extreme", () => {
  it("stretches the nearest wick to the exchange's low and high so the check passes (EQT: 51.52 vs 50.80)", () => {
    const reg = (open: number, high: number, low: number, close: number): Bar => ({ ...bar(open, high, low, close), session: "regular" });
    const bars = [reg(52, 52.4, 51.9, 52.1), reg(52.1, 52.2, 51.52, 51.7), reg(51.7, 52.0, 51.6, 51.9)];
    const meta: Exchange = { dateKey: "2026-11-27", dayHigh: 52.6, dayLow: 50.8, previousClose: 52, price: 51.9 };
    expect(extendToExchange(bars, meta)).toBe(2);
    expect(Math.min(...bars.map((b) => b.low))).toBe(50.8);
    expect(Math.max(...bars.map((b) => b.high))).toBe(52.6);
    expect(bars[1]).toMatchObject({ open: 52.1, close: 51.7 });
    const a: Analysis = { todayDate: "2026-11-27", lastTs: 0, lastPrice: 51.9, dayHigh: 52.6, dayLow: 50.8, priorClose: 52 };
    expect(verifyAgainstExchange(a, meta, { weekday: "Fri", minOfDay: 1140, dateKey: "2026-11-27", unix: 0 })).toEqual([]);
  });

  it("leaves candles alone when they already reach the exchange's range", () => {
    const bars: Bar[] = [{ ...bar(52, 52.6, 50.8, 52.1), session: "regular" }];
    expect(extendToExchange(bars, { dateKey: "2026-11-27", dayHigh: 52.6, dayLow: 50.8, previousClose: 52, price: 52.1 })).toBe(0);
  });
});
