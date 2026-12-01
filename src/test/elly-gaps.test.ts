import { describe, expect, it } from "vitest";
import { gapOf, rankGaps, type GapFeed } from "@/lib/elly/gaps";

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
