import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gapOf, moverOf, pickOf, rankGaps, rankMovers, rankPicks, type GapFeed } from "@/lib/elly/gaps";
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
  // Yesterday ranged 98–102 and closed at 100. Premarket: an hour and more of prints ending at the last price.
  const pm = (from: number, to: number) => Array.from({ length: 16 }, (_, i) => from + ((to - from) * i) / 15);
  const withRange = (symbol: string, pre: number[], session: number[] = []) => gapOf({ ...feed(symbol, 100, pre, session), yHi: 102, yLo: 98 })!;

  it("lists calls to trade above yesterday's high and puts below yesterday's low", () => {
    expect(pickOf(withRange("UP", pm(101, 103)))).toMatchObject({ dir: "LONG", tier: "TRADE", level: 102, price: 103 });
    expect(pickOf(withRange("DOWN", pm(99, 97)))).toMatchObject({ dir: "SHORT", tier: "TRADE", level: 98, price: 97 });
  });

  it("drops a stock that fell well back inside yesterday's range, and one near the level that is fading without having tested it", () => {
    expect(pickOf(withRange("FADE", [...pm(101, 103), ...pm(103, 100.5)]))).toBeNull();
    expect(pickOf(withRange("SLIDE", [...pm(101, 101.95), ...pm(101.95, 101.2)]))).toBeNull();
  });

  it("watches a stock that traded through the level in premarket and sits just back inside", () => {
    expect(pickOf(withRange("TESTED", [...pm(101, 103), ...pm(103, 101.8)]))).toMatchObject({ dir: "LONG", tier: "WATCH", tested: true, level: 102 });
  });

  it("watches within 1% of yesterday's high or low, not further", () => {
    expect(pickOf(withRange("REACH", pm(100.2, 101.1)))).toMatchObject({ dir: "LONG", tier: "WATCH", tested: false });
    expect(pickOf(withRange("FAR", pm(100.2, 100.9)))).toBeNull();
  });

  it("trusts a gap with three premarket prints, not fewer", () => {
    expect(pickOf(withRange("LIGHT", [103, 104, 105]))).toMatchObject({ tier: "TRADE" });
    expect(pickOf(withRange("THIN", [104, 105]))).toBeNull();
  });

  it("lists every stock that qualifies", () => {
    const many = Array.from({ length: 40 }, (_, i) => withRange(`T${i}`, pm(101, 103 + i * 0.01)));
    expect(rankPicks(many)).toHaveLength(40);
  });

  it("watches a stock still inside yesterday's range that is gapping to within reach of the level", () => {
    expect(pickOf(withRange("NEAR", pm(101, 101.8)))).toMatchObject({ dir: "LONG", tier: "WATCH", level: 102 });
    expect(pickOf(withRange("NEARDOWN", pm(99, 98.2)))).toMatchObject({ dir: "SHORT", tier: "WATCH", level: 98 });
  });

  it("leaves out the middle of yesterday's range, a stock with no range and a gap on thin premarket trading", () => {
    expect(pickOf(withRange("IN", pm(100, 100.5)))).toBeNull();
    expect(pickOf(gapOf(feed("NORANGE", 100, pm(105, 110)))!)).toBeNull();
    expect(pickOf(withRange("NOPM", [], [105, 106]))).toBeNull();
  });

  it("lets the exchange's exact high and low overrule the feed's stand-in", () => {
    expect(pickOf(withRange("WICK", pm(101, 103)), { pdh: 104.5, pdl: 97 })).toBeNull();
    expect(pickOf(withRange("WICK", pm(101, 103)), { pdh: 103.2, pdl: 97 })).toMatchObject({ tier: "WATCH", level: 103.2 });
    expect(pickOf(withRange("WICK", pm(101, 103)), { pdh: 102.6, pdl: 97 })).toMatchObject({ tier: "TRADE", level: 102.6 });
  });

  it("keeps a pick fixed at its premarket price after the open", () => {
    expect(pickOf(withRange("LATER", pm(101, 103), [101, 100]))).toMatchObject({ dir: "LONG", tier: "TRADE", price: 103 });
  });

  it("ranks trade picks ahead of watch picks, the best score first", () => {
    const list = rankPicks([withRange("NEAR", pm(101, 101.8)), withRange("SMALL", pm(101, 102.3)), withRange("BIG", pm(101, 105)), withRange("IN", pm(100, 100.5))]);
    expect(list.map((p) => `${p.symbol}:${p.tier}`)).toEqual(["BIG:TRADE", "SMALL:TRADE", "NEAR:WATCH"]);
    expect(list[0]!.score).toBeGreaterThan(list[1]!.score);
  });

  it("scores a pick that fades in premarket below one holding its high", () => {
    const hold = pickOf(withRange("HOLD", pm(102.5, 104)))!, fade = pickOf(withRange("SLIP", [...pm(102.5, 106), ...pm(106, 104)].slice(0, 32)))!;
    expect(hold.price).toBe(fade.price);
    expect(hold.score).toBeGreaterThan(fade.score);
  });
});

describe("EllyD bullish and bearish through the day", () => {
  // Yesterday ranged 98–102; premarket ran 101–103, so the highs to beat are 102 and 103.
  const pre = [101, 102, 103, 102.5];
  const day = (symbol: string, session: number[]) => gapOf({ ...feed(symbol, 100, pre, session), yHi: 102, yLo: 98 })!;
  const END = OPEN + 23400;

  it("is bullish once a 10-minute candle closes above both yesterday's high and the premarket high", () => {
    expect(moverOf(day("UP", [102, 103.5, 104, 105]), END)).toMatchObject({ dir: "LONG", pd: 102, pm: 103, level: 103, price: 105, since: OPEN + 600 });
    expect(moverOf(day("UP", [102, 103.5, 104, 105]), END)?.changePct).toBeCloseTo(5);
  });

  it("is not bullish above yesterday's high alone", () => {
    expect(moverOf(day("HALF", [102, 102.5, 102.6, 102.8]), END)).toBeNull();
  });

  it("is bearish below both yesterday's low and the premarket low", () => {
    expect(moverOf(day("DOWN", [99, 97.5, 97, 96]), END)).toMatchObject({ dir: "SHORT", pd: 98, pm: 101, level: 98 });
  });

  it("waits for the 10-minute candle to finish", () => {
    const g = day("LIVE", [102, 102.5, 104, 105]);
    expect(moverOf(g, OPEN + 900)).toBeNull(); // the second candle, 09:40–09:50, is still forming
    expect(moverOf(g, OPEN + 1200)).toMatchObject({ dir: "LONG", since: OPEN + 1200 });
  });

  it("drops a stock whose latest 10-minute close came back inside, and plots the regular session only", () => {
    expect(moverOf(day("BACK", [104, 105, 103, 102.5]), END)).toBeNull();
    expect(moverOf(day("UP", [102, 103.5, 104, 105]), END)?.line).toEqual([102, 103.5, 104, 105]);
  });

  it("lists the biggest gainers and the biggest losers first", () => {
    const { bull, bear } = rankMovers([day("A", [104, 104]), day("B", [106, 107]), day("C", [97, 96]), day("D", [95, 93]), day("E", [100, 100])], END);
    expect(bull.map((m) => m.symbol)).toEqual(["B", "A"]);
    expect(bear.map((m) => m.symbol)).toEqual(["D", "C"]);
  });
});

describe("EllyD scan list", () => {
  it("scans the Focused dashboard's whole list", () => {
    const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
    const list = JSON.parse(/const LIST_SYMBOLS = (\[[^\]]*\]);/.exec(html)![1]!) as string[];
    expect([...SCAN_UNIVERSE].sort()).toEqual([...new Set(list)].sort());
  });
});
