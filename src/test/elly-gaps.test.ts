import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gapOf, pickOf, rankGaps, rankPicks, type GapFeed } from "@/lib/elly/gaps";
import { SCAN_UNIVERSE } from "@/lib/elly/universe";

const OPEN = 1_000_000;
const feed = (symbol: string, prev: number, pre: (number | null)[], session: number[] = []): GapFeed => ({
  symbol, name: symbol, prev, open: OPEN,
  t: [...pre.map((_, i) => OPEN - (pre.length - i) * 300), ...session.map((_, i) => OPEN + i * 300)],
  c: [...pre, ...session],
});

describe("EllyD premarket gappers", () => {
  it("measures the gap from yesterday's close to the last premarket price", () => {
    const g = gapOf(feed("UP", 100, [101, null, 104]));
    expect(g?.gapPct).toBeCloseTo(4);
    expect(g).toMatchObject({ pm: 104, price: 104, sincePct: 0, pmCount: 2 });
  });

  it("keeps the gap fixed after the open and tracks the move since", () => {
    const g = gapOf(feed("UP", 100, [104], [105, 106.08]));
    expect(g?.gapPct).toBeCloseTo(4);
    expect(g?.sincePct).toBeCloseTo(2);
    expect(g?.price).toBe(106.08);
  });

  it("uses the first session price when a stock had no premarket trades", () => {
    expect(gapOf(feed("THIN", 50, [], [51, 52]))?.gapPct).toBeCloseTo(2);
    expect(gapOf(feed("NONE", 50, [null]))).toBeNull();
  });

  it("lists only strong gaps, biggest first in either direction", () => {
    const gaps = [feed("A", 100, [100.5]), feed("B", 100, [97]), feed("C", 100, [102]), feed("D", 100, [105])].map((f) => gapOf(f)!);
    expect(rankGaps(gaps, 1).map((g) => g.symbol)).toEqual(["D", "B", "C"]);
    expect(rankGaps(gaps, 1, "UP").map((g) => g.symbol)).toEqual(["D", "C"]);
    expect(rankGaps(gaps, 1, "DOWN").map((g) => g.symbol)).toEqual(["B"]);
  });
});

describe("EllyD morning trade list", () => {
  // Yesterday ranged 98–102 and closed at 100.
  const withRange = (symbol: string, pre: number[], session: number[] = []) => gapOf({ ...feed(symbol, 100, pre, session), yHi: 102, yLo: 98 })!;

  it("picks calls above yesterday's high and puts below yesterday's low", () => {
    expect(pickOf(withRange("UP", [103]))).toMatchObject({ dir: "LONG", level: 102, price: 103 });
    expect(pickOf(withRange("DOWN", [97]))).toMatchObject({ dir: "SHORT", level: 98, price: 97 });
  });

  it("leaves out a stock still inside yesterday's range, however big the gap", () => {
    expect(pickOf(withRange("IN", [101.9]))).toBeNull();
    expect(pickOf(withRange("EDGE", [102]))).toBeNull();
    expect(pickOf(gapOf(feed("NORANGE", 100, [110]))!)).toBeNull();
  });

  it("lets the exchange's exact high and low overrule the feed's stand-in", () => {
    expect(pickOf(withRange("WICK", [103]), { pdh: 103.5, pdl: 97 })).toBeNull();
    expect(pickOf(withRange("WICK", [103]), { pdh: 102.6, pdl: 97 })).toMatchObject({ dir: "LONG", level: 102.6 });
  });

  it("keeps a pick fixed at its premarket price after the open", () => {
    expect(pickOf(withRange("FADE", [103], [101, 100]))).toMatchObject({ dir: "LONG", price: 103 });
  });

  it("ranks picks by the size of the gap, either way", () => {
    const list = rankPicks([withRange("A", [103]), withRange("B", [94]), withRange("C", [100.5]), withRange("D", [105])]);
    expect(list.map((p) => p.symbol)).toEqual(["B", "D", "A"]);
  });

  it("scans the Focused dashboard's whole list", () => {
    const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
    const list = JSON.parse(/const LIST_SYMBOLS = (\[[^\]]*\]);/.exec(html)![1]!) as string[];
    expect([...SCAN_UNIVERSE].sort()).toEqual([...new Set(list)].sort());
  });
});
