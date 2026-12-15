import { describe, expect, it } from "vitest";
import { caughtOf, leadRank, reviewDay } from "@/lib/elly/review";
import type { EBar } from "@/lib/elly/engine";

// Wed 14 Jan 2026 (New York is UTC-5): premarket 99.60–100.50, yesterday's range 97–103 (an inside day for the core rules).
const at = (day: number, hh: number, mm: number) => Date.UTC(2026, 0, day, hh + 5, mm) / 1000;
function bars(start: number, closes: number[], from: number): EBar[] {
  let prev = from;
  return closes.map((c, i) => { const o = prev; prev = c; return { t: start + i * 300, o, c, h: Math.max(o, c) + 0.01, l: Math.min(o, c) - 0.01, v: 1000 }; });
}
const flat = (n: number, p: number) => Array.from({ length: n }, () => p);
const DAILY: EBar[] = [{ t: at(12, 9, 30), o: 100, c: 99.5, h: 100.2, l: 99.1 }, { t: at(13, 9, 30), o: 99.5, c: 100, h: 103, l: 97 }];
const PRE = bars(at(14, 8, 0), [100.2, 100, ...flat(16, 100.1)], 100).map((b, i) => (i === 0 ? { ...b, h: 100.5 } : i === 1 ? { ...b, l: 99.6 } : b));
const UP = [100.2, 100.3, 100.7, 100.9, 101.1, 101.3, 101.5, 101.7, 101.5, 101.3, 101.1, 100.95, 101.05, 101.3, 101.6, 101.9, 102.4];
const FIVE = [...bars(at(13, 9, 30), flat(78, 100), 100), ...PRE, ...bars(at(14, 9, 30), UP, 100.1), ...bars(at(15, 9, 30), flat(6, 102), 102)];

describe("reviewDay: the newest finished session", () => {
  it("is the last session once the market has closed", () => {
    expect(reviewDay(FIVE, at(15, 20, 0))).toBe("2026-01-15");
  });
  it("leaves out today's session while it is still trading", () => {
    expect(reviewDay(FIVE, at(15, 10, 0))).toBe("2026-01-14");
    expect(reviewDay(FIVE, at(15, 6, 0))).toBe("2026-01-14");
  });
});

describe("caughtOf: the entries the rules fired on a past day", () => {
  it("lists the early calls entry with its result and how far it ran, ignoring later days", () => {
    const [c, ...rest] = caughtOf("T", FIVE, DAILY, "2026-01-14");
    expect(rest).toHaveLength(0);
    expect(c).toMatchObject({ symbol: "T", dir: "LONG", early: true, result: "T1", close: 102.4 });
    expect(c!.entry).toBeGreaterThan(100.5);
    expect(c!.best).toBeCloseTo(102.41);
    expect(c!.bestPct).toBeGreaterThan(0);
    // The premarket high broke on the 09:40 candle; the day ran from 100.10 to 102.40.
    expect(c!.brokeAt).toBeLessThan(c!.at);
    expect(c!.dayPct).toBeCloseTo(2.3, 1);
  });
  it("is empty for a day with no entry", () => {
    expect(caughtOf("T", FIVE, DAILY, "2026-01-13")).toEqual([]);
  });
});

describe("leadRank: broke first and moved the most", () => {
  const row = (symbol: string, at: number | null, move: number) => ({ symbol, at, move });
  const order = (rows: ReturnType<typeof row>[]) => leadRank(rows, (r) => r.at, (r) => r.move).map((r) => r.symbol);
  it("leads with the ticker that is first on both counts", () => {
    expect(order([row("LATE", 300, 1), row("LEAD", 100, 4), row("MID", 200, 2)])).toEqual(["LEAD", "MID", "LATE"]);
  });
  it("weighs an early break against a bigger move, the bigger move settling a tie", () => {
    // EARLY: 1st by time, 2nd by move. BIG: 2nd by time, 1st by move. Same sum, so the bigger move leads.
    expect(order([row("EARLY", 100, 2), row("BIG", 200, 5), row("SLOW", 300, 1)])).toEqual(["BIG", "EARLY", "SLOW"]);
  });
  it("tickers that broke on the same candle are ordered by their move", () => {
    expect(order([row("A", 100, 4), row("B", 100, 3.5), row("C", 100, 8), row("D", 200, 5)])).toEqual(["C", "A", "B", "D"]);
  });
  it("puts rows with no break time last", () => {
    expect(order([row("NONE", null, 9), row("A", 100, 1)])).toEqual(["A", "NONE"]);
  });
});
