import { describe, expect, it } from "vitest";
import { boardPlan, screenOf, type ScreenRank } from "@/lib/elly/board";
import { gapOf } from "@/lib/elly/gaps";
import type { Live } from "@/lib/elly/live";
import type { EarlyScan } from "@/lib/elly/early";

const live = (symbol: string, fromPct: number, past = true) => ({ symbol, fromPct, outsideDay: past, outOfMiddle: past }) as Live;
const early = (symbol: string, awayPct: number) => ({ symbol, awayPct }) as EarlyScan;

describe("boardPlan: the live charts go to the stocks closest to an entry", () => {
  const ranks = new Map<string, ScreenRank>([["WAITING", 2], ["PULLBACK", 1], ["ENTRY", 0]]);
  it("keeps the lanes' tickers, then the pre-check's picks (entry, pullback, waiting), then the nearest to a pullback", () => {
    expect(boardPlan({ sticky: ["CALLED"], ranks, live: [live("FAR", 3), live("NEAR", 0.1), live("INSIDE", 0, false)], early: [early("TREND", 0.5)], rest: ["PICK", "NEAR"] }))
      .toEqual(["CALLED", "ENTRY", "PULLBACK", "WAITING", "NEAR", "TREND", "FAR", "PICK"]);
  });
  it("a big mover far from its pullback loses its place to a small one at its pullback when places run out", () => {
    expect(boardPlan({ sticky: [], ranks: new Map(), live: [live("RUNNER", 4), live("AT_EMA", 0.05)], early: [], rest: ["RUNNER"], count: 1 })).toEqual(["AT_EMA"]);
  });
  it("never drops a ticker already called in a lane", () => {
    expect(boardPlan({ sticky: ["A", "B"], ranks, live: [], early: [], rest: [], count: 2 })).toEqual(["A", "B"]);
  });
});

describe("screenOf: the pre-check needs the exchange's range", () => {
  it("reads nothing without yesterday's checked high and low", () => {
    const g = gapOf({ symbol: "X", name: "X", prev: 100, open: 1_000_000, t: [999_700, 1_000_000], c: [100, 101] })!;
    expect(screenOf(g, undefined, 1_000_600)).toBeNull();
  });
});
