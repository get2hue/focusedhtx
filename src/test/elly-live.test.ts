import { describe, expect, it } from "vitest";
import { gapOf, rankPicks, type GapFeed } from "@/lib/elly/gaps";
import { bestOf, boardOf, rankWatch, confirmRipe, groupBest, liveOf, marketRead, rankLive, rankRipe, setupTypeOf, strengthOf, whyOf, type Ripe } from "@/lib/elly/live";
import { ELLY_CONFIG } from "@/lib/elly/config";

const OPEN = 1_000_000;
// 5-minute closes: `pre` ends at the open, `session` starts at it. Yesterday's range is 95–100.
const feed = (symbol: string, pre: number[], session: number[]): GapFeed => ({
  symbol, name: symbol, prev: 98, open: OPEN, yHi: 100, yLo: 95,
  t: [...pre.map((_, i) => OPEN - (pre.length - i) * 300), ...session.map((_, i) => OPEN + i * 300)],
  c: [...pre, ...session],
});
const flat = (n: number, v: number) => Array.from({ length: n }, () => v);
const live = (f: GapFeed, bars: number) => liveOf(gapOf(f)!, OPEN + bars * 300);

describe("EllyD live setups", () => {
  it("shows four live callouts per page", () => {
    expect(ELLY_CONFIG.best.calloutsPerPage).toBe(4);
  });
  it("is GO when the 10-minute close is beyond the premarket range and yesterday's range with the 8 EMA agreeing", () => {
    // Premarket 99–101; the session closes at 103: above PMH 101, above PDH 100, above the 8 EMA.
    const l = live(feed("GO", [...flat(10, 99), ...flat(10, 101)], [102, 103]), 2);
    expect(l).toMatchObject({ dir: "LONG", tier: "GO", outOfMiddle: true, outsideDay: true, emaAgrees: true, pd: 100, pm: 101 });
  });
  it("is only WATCH while the day is still inside yesterday's range", () => {
    // Premarket 96–97, session closes at 98: out of the middle and above the 8 EMA, but below PDH 100.
    const l = live(feed("IN", [...flat(10, 96), ...flat(10, 97)], [97.5, 98]), 2);
    expect(l).toMatchObject({ dir: "LONG", tier: "WATCH", outsideDay: false, outOfMiddle: true, emaAgrees: true });
  });
  it("lists nothing in the middle of both ranges, and puts mirror calls", () => {
    expect(live(feed("MID", [...flat(10, 96), ...flat(10, 99)], [97, 97]), 2)).toBeNull();
    const l = live(feed("DN", [...flat(10, 97), ...flat(10, 96)], [94.5, 94]), 2);
    expect(l).toMatchObject({ dir: "SHORT", tier: "GO", pd: 95, pm: 96 });
  });
  it("reads only finished 10-minute candles and marks a price back at the 8 EMA", () => {
    const f = feed("TAP", [...flat(10, 99), ...flat(10, 101)], [102, 103]);
    // One 5-minute bar in: no finished session candle yet.
    expect(live(f, 1)).toBeNull();
    const far = live(f, 2)!;
    expect(far.atEma).toBe(false);
    expect(far.fromEmaPct).toBeGreaterThan(0.15);
    // The next bar comes back to the 8 EMA: still GO from the finished candle, now at the tap.
    const back = live(feed("TAP", [...flat(10, 99), ...flat(10, 101)], [102, 103, far.ema8]), 3)!;
    expect(back).toMatchObject({ tier: "GO", atEma: true });
    expect(rankLive([gapOf(f)!, gapOf(feed("IN", [...flat(10, 96), ...flat(10, 97)], [97.5, 98]))!], OPEN + 600).map((x) => x.tier)).toEqual(["GO", "WATCH"]);
  });
});

describe("EllyD live setups: the newest price", () => {
  const pre = [...flat(10, 99), ...flat(10, 101)];
  it("names the level retest as the L entry when the price comes back to the broken level", () => {
    // PMH 101 is the last level broken; the newest price 101.05 is back at it.
    const l = live(feed("L", pre, [102, 103, 101.05]), 3)!;
    expect(l).toMatchObject({ tier: "GO", status: "FRESH", setup: "L", triggerName: "PMH", trigger: 101, miss: "" });
  });
  it("is no longer GO once the newest price is back in the middle or has lost the 8 EMA", () => {
    expect(live(feed("MID", pre, [102, 103, 100.4]), 3)).toMatchObject({ tier: "WATCH", status: "BACK", miss: "Back in the middle", gates: 2 });
    // A long run keeps the 8 EMA far above the levels; a drop under it is still above both levels.
    const run = [102, 104, 106, 108, 110, 112, 114, 116];
    const far = live(feed("EMA", pre, run), 8)!;
    const lost = live(feed("EMA", pre, [...run, far.ema8 * 0.99]), 9)!;
    expect(lost.price).toBeGreaterThan(101.5);
    expect(lost).toMatchObject({ tier: "WATCH", miss: "Lost the 8 EMA — no calls" });
  });
  it("says wait while the price floats away from the 8 EMA, with a rough stop and target", () => {
    const l = live(feed("EXT", pre, [102, 103]), 2)!;
    expect(l).toMatchObject({ tier: "GO", status: "WAIT", stop: 101, target: 103 });
    expect(l.fromPct).toBeGreaterThan(0.15);
  });
});

describe("EllyD market read", () => {
  const row = (symbol: string, price: number) => ({ symbol, price, pmh: 101, pml: 99, pdh: 102, pdl: 98 });
  it("calls chop when SPY and QQQ are both inside the premarket range", () => {
    expect(marketRead([row("SPY", 100), row("QQQ", 100.5)])).toMatchObject({ tone: "CHOP", why: "SPY 100.00 and QQQ 100.50 are both inside the premarket high/low range." });
  });
  it("calls a trend only when both are on the same side, mixed otherwise", () => {
    expect(marketRead([row("SPY", 103), row("QQQ", 101.5)])?.tone).toBe("UP");
    expect(marketRead([row("SPY", 97), row("QQQ", 98.5)])?.tone).toBe("DOWN");
    expect(marketRead([row("SPY", 103), row("QQQ", 100)])?.tone).toBe("MIXED");
    expect(marketRead([{ ...row("SPY", 103), pmh: null }])).toBeNull();
  });
});

describe("EllyD board", () => {
  const pre = [...flat(10, 99), ...flat(10, 101)];
  const pick = (symbol: string) => ({ symbol }) as Parameters<typeof boardOf>[0][number];
  it("follows the morning picks before the bell", () => {
    expect(boardOf([pick("A"), pick("B"), pick("C")], [], 2)).toEqual(["A", "B"]);
  });
  it("follows the stocks beyond both ranges once the session is open, the biggest move first, and keeps one through an 8 EMA pullback", () => {
    const run = [102, 104, 106, 108, 110, 112, 114, 116];
    const far = live(feed("BIG", pre, run), 8)!;
    const rows = [
      live(feed("SMALL", pre, [102, 103]), 2)!,
      live(feed("BIG", pre, [...run, far.ema8 * 0.99]), 9)!, // lost the 8 EMA for now: WATCH, still beyond both ranges
      live(feed("IN", [...flat(10, 96), ...flat(10, 97)], [97.5, 98]), 2)!, // inside yesterday's range
    ];
    expect(rows[1]!.tier).toBe("WATCH");
    expect(boardOf([pick("A"), pick("SMALL")], rows, 4)).toEqual(["BIG", "SMALL", "A"]);
  });
});

describe("EllyD ripe now", () => {
  const up = (sym: string, pre: number[], session: number[]) => gapOf(feed(sym, pre, session))!;
  it("lists after the open every stock that passes all three gates, gappers first, then the pullback first", () => {
    // prev 98: premarket 101 is a +3.1% gap up.
    const pre = [...flat(10, 99), ...flat(10, 101)];
    const goFar = up("FAR", pre, [102, 103]);
    const goAt = up("AT", pre, [102, 103, 101.05]);
    // GO but no gap: premarket sits at yesterday's close.
    const flatPre = gapOf({ ...feed("FLAT", [...flat(10, 97), ...flat(10, 98)], [100.5, 101]), prev: 98 })!;
    const lives = rankLive([goFar, goAt, flatPre], OPEN + 900);
    const ripe = rankRipe([], lives, 1, true);
    expect(ripe.map((r) => [r.symbol, r.status, r.gapper])).toEqual([["AT", "FRESH", true], ["FAR", "WAIT", true], ["FLAT", ripe[2]?.status, false]]);
  });
  it("lists before the open every stock whose premarket is already beyond yesterday's range", () => {
    const g = up("PRE", [...flat(10, 99), ...flat(10, 101)], []);
    const picks = rankPicks([g]);
    expect(picks[0]).toMatchObject({ tier: "TRADE", dir: "LONG" });
    expect(rankRipe(picks, [], 1, false).map((r) => [r.symbol, r.status])).toEqual([["PRE", "PRE"]]);
    expect(rankRipe(picks, [], 5, false).map((r) => [r.symbol, r.gapper])).toEqual([["PRE", false]]);
  });
});

describe("EllyD ripe now: the 8 EMA tap", () => {
  it("keeps a trending gapper whose last close dipped just under the 8 EMA as TAP, and drops one that fell far under it", () => {
    const pre = [...flat(10, 99), ...flat(10, 101)];
    const run = [102, 104, 106, 108, 110, 112, 114, 116];
    const far = live(feed("RUN", pre, run), 8)!;
    const tap = gapOf(feed("RUN", pre, [...run, far.ema8 * 0.999, far.ema8 * 0.999]))!;
    const deep = gapOf(feed("DEEP", pre, [...run, far.ema8 * 0.98, far.ema8 * 0.98]))!;
    const lives = rankLive([tap, deep], OPEN + 10 * 300);
    expect(rankRipe([], lives, 1, true).map((r) => [r.symbol, r.status])).toEqual([["RUN", "TAP"]]);
  });
});

const by0 = (rows: readonly Ripe[], sym: string) => { const r = rows.find((x) => x.symbol === sym); if (!r) throw new Error(`No ${sym}`); return r; };
describe("EllyD what to trade today", () => {
  const pre = [...flat(10, 99), ...flat(10, 101)];
  const g = (sym: string, p: number[], session: number[], prev = 98) => gapOf({ ...feed(sym, p, session), prev })!;
  it("lists only setups with at least four of the five conditions lined up", () => {
    const at = g("AT", pre, [102, 103, 101.05]);
    const far = g("FAR", pre, [102, 103]);
    // Passes every gate but never gapped: premarket sat at yesterday's close.
    const noGap = g("FLAT", [...flat(10, 97), ...flat(10, 98)], [100.5, 100.8]);
    const ripe = rankRipe([], rankLive([far, at, noGap], OPEN + 900), 1, true);
    expect(ripe.map((r) => r.symbol).sort()).toEqual(["AT", "FAR", "FLAT"]);
    // AT sits at its pullback (4 of 5) and leads; FAR is extended but up 5% (a strong runner, listed to wait
    // for its pullback); FLAT is extended and has not moved 3% its way, so it stays off.
    expect(bestOf(ripe, null).map((r) => r.symbol)).toEqual(["AT", "FAR"]);
    expect(whyOf(by0(ripe, "FAR"), null).path).toBe("RUNNER");
    expect(whyOf(by0(ripe, "FLAT"), null).path).toBeNull();
    // A runner that stopped holding a gate (no longer a live GO) or is giving its gap back is not listed.
    const far0 = by0(ripe, "FAR");
    expect(bestOf([{ ...far0, live: { ...far0.live!, tier: "WATCH" as const } }], null)).toEqual([]);
    expect(bestOf([{ ...far0, changePct: far0.gapPct - 0.1 }], null)).toEqual([]);
    const by = new Map(ripe.map((r) => [r.symbol, r]));
    expect(strengthOf(by.get("AT")!, null).score).toBeGreaterThan(strengthOf(by.get("FAR")!, null).score);
    // The market read adds one condition for the side it agrees with and never removes a stock.
    expect(strengthOf(by.get("FAR")!, "UP").score).toBe(strengthOf(by.get("FAR")!, "DOWN").score + 1);
    expect(strengthOf(by.get("FAR")!, "UP").of).toBe(5);
  });
  it("retains all 30 top-quality live setups, with no cap on how many", () => {
    const gaps = Array.from({ length: 30 }, (_, i) => g(`GOOD${i}`, pre, [102, 103, 101.05]));
    const ripe = rankRipe([], rankLive(gaps, OPEN + 900), 1, true);
    expect(bestOf(ripe, null, Infinity)).toHaveLength(30);
    expect(bestOf(ripe, null, Infinity).map((r) => r.symbol).sort()).toEqual(gaps.map((r) => r.symbol).sort());
  });
  it("keeps only the six strongest setups for a fast decision", () => {
    const base = rankRipe([], rankLive([g("AT", pre, [102, 103, 101.05])], OPEN + 900), 1, true)[0];
    if (!base) throw new Error("Expected a pullback fixture");
    const weak = Array.from({ length: 45 }, (_, i) => ({ ...base, symbol: `W${String(i).padStart(2, "0")}`, gapPct: 0, gapper: false }));
    const out = bestOf([...weak, base], null);
    expect(ELLY_CONFIG.best.max).toBe(6);
    expect(out).toHaveLength(6);
    // The gapper lines up one more condition than the clean non-gapper pullbacks, so it survives the cut on top.
    expect(out[0]?.symbol).toBe("AT");
  });
  it("keeps a confirmed ready pullback ahead of a higher-scoring runner", () => {
    const base = rankRipe([], rankLive([g("AT", pre, [102, 103, 101.05])], OPEN + 900), 1, true)[0];
    if (!base?.live) throw new Error("Expected a pullback fixture");
    const ready = { ...base, symbol: "READY", dir: "SHORT" as const, changePct: -3, gapper: false, gapPct: 0 };
    const runner = { ...base, symbol: "RUNNER", status: "WAIT" as const, changePct: 10 };
    expect(strengthOf(runner, "UP").score).toBeGreaterThan(strengthOf(ready, "UP").score);
    expect(bestOf([runner, ready], "UP").map((r) => r.symbol)).toEqual(["READY", "RUNNER"]);
  });
  it("the watchlist keeps every ripe stock: shortlist matches first, the other ripe stocks after them", () => {
    const base = rankRipe([], rankLive([g("AT", pre, [102, 103, 101.05])], OPEN + 900), 1, true)[0];
    if (!base?.live) throw new Error("Expected a pullback fixture");
    const flat = { ...base, symbol: "FLAT", status: "WAIT" as const, gapper: false, gapPct: 0, changePct: -1 };
    expect(bestOf([flat, base], null, Infinity).map((r) => r.symbol)).toEqual(["AT"]);
    expect(rankWatch([flat, base], null).map((r) => r.symbol)).toEqual(["AT", "FLAT"]);
  });
  it("lists only what the chart confirms, worded by the chart's state", () => {
    const tap = rankRipe([], rankLive([g("AT", pre, [102, 103, 101.05])], OPEN + 900), 1, true)[0]!;
    const read = (state: "CHOP" | "WATCH" | "READY" | "TRIGGERED" | "DONE", dir: "LONG" | "SHORT" | null = "LONG") => ({ state, dir, premarket: false });
    // No candles in hand yet: not listed, still to check.
    expect(confirmRipe(tap, undefined)).toBe("PENDING");
    // The chart says no trade (no break it accepts, lost the 8 EMA), done for the day, or the other side: dropped.
    expect(confirmRipe(tap, read("CHOP", null))).toBeNull();
    expect(confirmRipe(tap, read("CHOP"))).toBeNull();
    expect(confirmRipe(tap, read("DONE", null))).toBeNull();
    expect(confirmRipe(tap, read("READY", "SHORT"))).toBeNull();
    // Confirmed at the pullback or in the trade: kept as it is.
    expect(confirmRipe(tap, read("READY"))).toBe(tap);
    expect(confirmRipe(tap, read("TRIGGERED"))).toBe(tap);
    // The chart says "wait for the pullback": the card may not say "at the pullback".
    expect(confirmRipe(tap, read("WATCH"))).toMatchObject({ symbol: "AT", status: "WAIT" });
    expect(confirmRipe({ ...tap, status: "WAIT" }, read("READY"))).toMatchObject({ status: "FRESH" });
    // A stopped-out setup has failed: off the list until the chart fires a new entry.
    expect(confirmRipe(tap, { ...read("READY"), stopOuts: 1 })).toBeNull();
    expect(confirmRipe(tap, { ...read("TRIGGERED"), stopOuts: 1 })).toBe(tap);
    // Back inside yesterday's range or the premarket range on the newest price: not listed, unless the trade is still open.
    const inside = { ...tap, price: tap.live!.pd - 0.01 };
    expect(confirmRipe(inside, read("READY"))).toBeNull();
    expect(confirmRipe(inside, read("TRIGGERED"))).toBe(inside);
    // Before the open there is nothing for the chart to confirm.
    const morning = { ...tap, status: "PRE" as const };
    expect(confirmRipe(morning, undefined)).toBe(morning);
  });
  it("groups matches by setup type, strongest first in each group, and explains why each one qualifies", () => {
    const tap = rankRipe([], rankLive([g("AT", pre, [102, 103, 101.05])], OPEN + 900), 1, true)[0]!;
    if (!tap.live) throw new Error("Expected a live fixture");
    const weakTap = { ...tap, symbol: "NO_GAP", gapPct: 0, gapper: false, live: { ...tap.live, setup: "E" as const } };
    const level = { ...tap, symbol: "LVL", live: { ...tap.live, setup: "L" as const } };
    const wait = { ...tap, symbol: "RUN", status: "WAIT" as const };
    expect(setupTypeOf(tap)).toBe(tap.live.setup === "L" ? "LEVEL" : "EMA");
    expect(setupTypeOf(level)).toBe("LEVEL");
    expect(setupTypeOf(wait)).toBe("EXTENDED");
    const groups = groupBest(bestOf([weakTap, wait, level, { ...tap, live: { ...tap.live, setup: "E" as const } }], "UP"));
    expect(groups.map((x) => x.type)).toEqual(["LEVEL", "EMA", "EXTENDED"]);
    // Within the 8 EMA group the gapper (more conditions) leads the non-gapper.
    expect(groups[1]?.rows.map((r) => r.symbol)).toEqual(["AT", "NO_GAP"]);
    const why = whyOf(tap, null);
    expect(why.path).toBe("SCORE");
    expect(why.gates.map((x) => x.label)).toEqual(["Outside day", "Out of the middle", "8 EMA agrees", "Still running past its gap"]);
    expect(why.gates.every((x) => x.ok)).toBe(true);
    expect(why.reason).toContain(`${why.strength.score} of 5`);
    // A clean pullback with no gap and the market against it is listed by the pullback rule, and says so.
    expect(whyOf(weakTap, "DOWN").path).toBe("PULLBACK");
    // An extended non-gapper is not on the list at all.
    expect(whyOf({ ...weakTap, status: "WAIT" as const, changePct: 1, live: { ...tap.live, fromEmaPct: 2 } }, "DOWN").path).toBeNull();
  });
  it("includes a clean non-gapper pullback without index agreement, but not an extended non-gapper", () => {
    const base = rankRipe([], rankLive([g("AT", pre, [102, 103, 101.05])], OPEN + 900), 1, true)[0];
    if (!base?.live) throw new Error("Expected a live pullback fixture");
    const clean = { ...base, symbol: "NO_GAP", gapPct: 0, gapper: false };
    const extended = { ...clean, symbol: "EXTENDED", status: "WAIT" as const, changePct: 1,
      live: { ...base.live, fromEmaPct: ELLY_CONFIG.best.nearEmaPct + 0.1 } };
    expect(strengthOf(clean, "DOWN").score).toBe(3);
    expect(bestOf([extended, clean, base], "DOWN").map((r) => r.symbol)).toEqual(["AT", "NO_GAP"]);
  });
  it("excludes clean-looking pullbacks that no longer hold either price gate", () => {
    const base = rankRipe([], rankLive([g("AT", pre, [102, 103, 101.05])], OPEN + 900), 1, true)[0];
    if (!base?.live) throw new Error("Expected a live pullback fixture");
    const clean = { ...base, gapPct: 0, gapper: false };
    expect(bestOf([{ ...clean, live: { ...base.live, outsideDay: false } }], null)).toEqual([]);
    expect(bestOf([{ ...clean, live: { ...base.live, outOfMiddle: false } }], null)).toEqual([]);
  });
  it("retains every qualifying morning setup beyond the former six-stock cap", () => {
    const gaps = Array.from({ length: 17 }, (_, i) => g(`PRE${i}`, pre, []));
    const ripe = rankRipe(rankPicks(gaps), [], 1, false);
    expect(bestOf(ripe, null, Infinity).map((r) => r.symbol).sort()).toEqual(gaps.map((r) => r.symbol).sort());
  });
  it("drops a gapper that has faded under its premarket price, and calls while the market trends down", () => {
    // Gapped to 104 (+6.1%), now 103: beyond every level but giving the gap back.
    const faded = g("FADE", [...flat(10, 102), ...flat(10, 104)], [104.5, 104.5, 104.5, 104.4]);
    const fadedRipe = rankRipe([], rankLive([{ ...faded, pm: 105, gapPct: ((105 - 98) / 98) * 100 }], OPEN + 1200), 1, true);
    expect(fadedRipe).toHaveLength(1);
    expect(bestOf(fadedRipe, null)).toEqual([]);
    const ripe = rankRipe([], rankLive([g("FAR", pre, [102, 103])], OPEN + 600), 1, true);
    // An extended gapper with a small move is short of the floor on its own, and the market never removes a side.
    expect(bestOf(ripe.map((r) => ({ ...r, changePct: 2.5, gapPct: 2 })), "DOWN")).toEqual([]);
    const at = rankRipe([], rankLive([g("AT", pre, [102, 103, 101.05])], OPEN + 900), 1, true);
    expect(bestOf(at, "DOWN").map((r) => r.symbol)).toEqual(["AT"]);
    expect(bestOf(at, "UP").map((r) => r.symbol)).toEqual(["AT"]);
  });
});
