import { describe, expect, it } from "vitest";
import { caughtOf, reviewDay } from "@/lib/elly/review";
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
  });
  it("is empty for a day with no entry", () => {
    expect(caughtOf("T", FIVE, DAILY, "2026-01-13")).toEqual([]);
  });
});
