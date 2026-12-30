import { describe, expect, it } from "vitest";
import { byTrend, trendRead, type TrendRead } from "@/lib/elly/trend";
import type { EBar } from "@/lib/elly/engine";

// 14:30 UTC = 09:30 New York in December.
const day = (d: number, h: number, m: number) => Date.UTC(2026, 11, d, h, m) / 1000;
const daily = (lastClose: number): EBar[] => Array.from({ length: 20 }, (_, i) => ({ t: day(1 + i, 14, 30) - 20 * 86400 + 86400 * 14, o: 100, h: 102, l: 98, c: i === 19 ? lastClose : 100 }));
/** Three earlier sessions with 1,000 shares a bar, then today's bars. */
function feed(today: { o: number; c: number; v: number }[]): EBar[] {
  const out: EBar[] = [];
  for (const d of [21, 22, 23]) for (let i = 0; i < 6; i++) out.push({ t: day(d, 14, 30 + i * 5), o: 100, h: 100.5, l: 99.5, c: 100, v: 1000 });
  today.forEach((b, i) => out.push({ t: day(24, 14, 30 + i * 5), o: b.o, h: Math.max(b.o, b.c), l: Math.min(b.o, b.c), c: b.c, v: b.v }));
  return out;
}
// Daily bars end on Dec 23 with a 4-point range (98 to 102), so the 14-day average range is 4.
const D = (close: number) => daily(close).map((b, i, all) => ({ ...b, t: day(23, 14, 30) - (all.length - 1 - i) * 86400 }));

describe("trendRead", () => {
  it("counts all five checks for a gap up on heavy volume that keeps rising", () => {
    const r = trendRead(feed([{ o: 104, c: 104.5, v: 3000 }, { o: 104.5, c: 105, v: 3000 }]), D(101.5), "LONG")!;
    expect(r.checks.map((c) => c.ok)).toEqual([true, true, true, true, true]);
    expect(r).toMatchObject({ score: 5, of: 5, grade: "STRONG" });
  });
  it("needs half an average day's range for the gap and 1.2 times the usual opening volume", () => {
    const r = trendRead(feed([{ o: 103.4, c: 103.6, v: 1100 }, { o: 103.6, c: 103.8, v: 1100 }]), D(101.5), "LONG")!;
    expect(r.checks.find((c) => c.key === "GAP")!.ok).toBe(false);
    expect(r.checks.find((c) => c.key === "VOLUME")!.ok).toBe(false);
    expect(r.grade).toBe("GOOD");
  });
  it("calls a put setup against the day while price is above the open", () => {
    const r = trendRead(feed([{ o: 100, c: 100.5, v: 1000 }, { o: 100.5, c: 101, v: 1000 }]), D(98.5), "SHORT")!;
    expect(r.checks.find((c) => c.key === "PD_CLOSE")!.ok).toBe(true);
    expect(r.grade).toBe("AGAINST");
  });
  it("reads an entry as of its own candle, not the newest price", () => {
    const bars = feed([{ o: 100, c: 100.5, v: 1000 }, { o: 100.5, c: 99, v: 1000 }]);
    expect(trendRead(bars, D(100), "LONG", day(24, 14, 30))!.checks.find((c) => c.key === "DAY")!.ok).toBe(true);
    expect(trendRead(bars, D(100), "LONG")!.checks.find((c) => c.key === "DAY")!.ok).toBe(false);
  });
  it("leaves the morning checks unknown before the open", () => {
    const pre: EBar[] = [...feed([]), { t: day(24, 13, 0), o: 104, h: 104, l: 104, c: 104, v: 10 }];
    const r = trendRead(pre, D(101.5), "LONG")!;
    expect(r.checks.map((c) => c.ok)).toEqual([true, true, null, null, null]);
    expect(r.grade).toBe("PLAIN");
  });
});

describe("byTrend", () => {
  it("puts strong first and against-the-day last, keeping the given order inside a grade", () => {
    const g = (grade: TrendRead["grade"]): TrendRead => ({ score: 0, of: 5, grade, checks: [] });
    const rows: [string, TrendRead | null][] = [["A", g("AGAINST")], ["B", g("GOOD")], ["C", null], ["D", g("STRONG")], ["E", g("GOOD")]];
    expect(byTrend(rows, (r) => r[1]).map((r) => r[0])).toEqual(["D", "B", "E", "C", "A"]);
  });
});
