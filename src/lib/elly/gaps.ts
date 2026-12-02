import { ELLY_CONFIG } from "./config";

// Premarket gappers for the top of the EllyD page: how far each stock sits from yesterday's close
// before the bell, strongest first. The gap is fixed at the last premarket price once the market opens.
export type GapFeed = {
  symbol: string;
  name: string;
  /** Yesterday's regular-session close. */
  prev: number;
  /** Start of the regular session (09:30 New York), in seconds. */
  open: number;
  t: number[];
  c: (number | null)[];
  /** Yesterday's session high and low of 5-minute closes: a close stand-in for PDH/PDL until the exact daily bar is read. */
  yHi?: number;
  yLo?: number;
};
export type Gap = {
  symbol: string;
  name: string;
  prev: number;
  /** The last premarket price (the first session price when a stock had no premarket trades). */
  pm: number;
  gapPct: number;
  /** The newest price and its move since the premarket price; equal to `pm` and 0 before the open. */
  price: number;
  sincePct: number;
  /** Prices from the start of premarket to now, and how many of them are premarket. */
  line: number[];
  pmCount: number;
  /** Time of the newest price, in seconds. */
  at: number;
  yHi: number | null;
  yLo: number | null;
  /** Highest and lowest premarket price (5-minute closes); null when the stock had no premarket trades. */
  pmHi: number | null;
  pmLo: number | null;
  /** Start of the regular session and the time of each price in `line`, in seconds. */
  open: number;
  lt: number[];
};

export function gapOf(feed: GapFeed): Gap | null {
  if (!(feed.prev > 0)) return null;
  const line: number[] = [], lt: number[] = [];
  let pm: number | null = null, pmCount = 0, at = 0, pmHi: number | null = null, pmLo: number | null = null;
  for (let i = 0; i < feed.t.length; i++) {
    const t = feed.t[i], c = feed.c[i];
    if (typeof t !== "number" || typeof c !== "number" || !(c > 0)) continue;
    if (t < feed.open) { pm = c; pmCount++; pmHi = Math.max(pmHi ?? c, c); pmLo = Math.min(pmLo ?? c, c); }
    line.push(c);
    lt.push(t);
    at = t;
  }
  const first = line[pmCount];
  const ref = pm ?? first;
  const price = line[line.length - 1];
  if (ref == null || price == null) return null;
  return { symbol: feed.symbol, name: feed.name, prev: feed.prev, pm: ref, gapPct: ((ref - feed.prev) / feed.prev) * 100, price, sincePct: ((price - ref) / ref) * 100, line, pmCount, at, yHi: feed.yHi ?? null, yLo: feed.yLo ?? null, pmHi, pmLo, open: feed.open, lt };
}

export type GapSide = "ALL" | "UP" | "DOWN";
/** Strong gaps only, biggest first whichever way they point. */
export function rankGaps(gaps: Gap[], minPct: number, side: GapSide = "ALL"): Gap[] {
  return gaps
    .filter((g) => Math.abs(g.gapPct) >= minPct && (side === "ALL" || (side === "UP") === g.gapPct > 0))
    .sort((a, b) => Math.abs(b.gapPct) - Math.abs(a.gapPct) || a.symbol.localeCompare(b.symbol));
}

// ---- the morning list: what to trade and what to watch ----
// The sheet's gate, read before the bell. TRADE: the premarket price is already beyond yesterday's high
// (an outside day up, calls only) or low (outside day down, puts only), and the premarket really traded.
// WATCH: still inside yesterday's range but within reach of the high or low, one push from an outside
// day: either gapping toward it and holding its own half of the premarket range, or premarket already
// traded through it. Anything else is an inside day and is left off. Every stock that qualifies is
// listed; the score puts the deepest, best-held setups first.
export type Tier = "TRADE" | "WATCH";
export type Pick = {
  symbol: string; name: string; dir: "LONG" | "SHORT"; tier: Tier;
  /** 0–100: how far through the level, the gap, how well premarket is holding and how actively it traded. */
  score: number;
  gapPct: number; price: number; level: number;
  /** Percent beyond yesterday's high or low; negative while still inside. */
  thruPct: number;
  /** Where the price sits in the premarket range, 1 = at the extreme on its own side. */
  hold: number;
  /** Watch only: premarket already traded beyond the level and came back inside. */
  tested: boolean;
  gap: Gap;
};
export type DayRange = { pdh: number; pdl: number };
const unit = (n: number) => Math.min(1, Math.max(0, n));

/** A trade or watch pick, or null; `exact` (the exchange's daily bar) wins over the feed's stand-in for yesterday's range. */
export function pickOf(g: Gap, exact?: DayRange | null): Pick | null {
  const r = ELLY_CONFIG.pick;
  const hi = exact ? exact.pdh : g.yHi, lo = exact ? exact.pdl : g.yLo;
  if (hi == null || lo == null || g.pmHi == null || g.pmLo == null || g.pmCount < r.minPmBars) return null;
  const near = r.nearPct / 100;
  const outside = g.pm > hi || g.pm < lo;
  const span = g.pmHi - g.pmLo, pos = span > 0 ? (g.pm - g.pmLo) / span : 0.5;
  const reachUp = g.pm >= hi * (1 - near), reachDown = g.pm <= lo * (1 + near);
  const testedUp = reachUp && g.pmHi > hi, testedDown = reachDown && g.pmLo < lo;
  const dir = g.pm > hi ? "LONG" : g.pm < lo ? "SHORT"
    : testedUp && !(testedDown && g.pm - lo < hi - g.pm) ? "LONG"
    : testedDown ? "SHORT"
    : reachUp && g.gapPct >= r.watchGapMin && pos >= r.holdMin ? "LONG"
    : reachDown && g.gapPct <= -r.watchGapMin && 1 - pos >= r.holdMin ? "SHORT" : null;
  if (!dir) return null;
  const hold = dir === "LONG" ? pos : 1 - pos;
  const tested = !outside && (dir === "LONG" ? testedUp : testedDown);
  const level = dir === "LONG" ? hi : lo;
  const thruPct = ((dir === "LONG" ? g.pm - hi : lo - g.pm) / level) * 100;
  const score = r.wThru * unit(thruPct / r.thruCap) + r.wGap * unit(Math.abs(g.gapPct) / r.gapCap) + r.wHold * unit(hold) + r.wActive * unit(g.pmCount / r.activeBars);
  return { symbol: g.symbol, name: g.name, dir, tier: outside ? "TRADE" : "WATCH", score: Math.round(score), gapPct: g.gapPct, price: g.pm, level, thruPct, hold, tested, gap: g };
}

/** Trade picks first, then watch picks; the highest score first inside each. */
export function rankPicks(gaps: Gap[], exact: Record<string, DayRange | undefined> = {}): Pick[] {
  return gaps
    .flatMap((g) => { const p = pickOf(g, exact[g.symbol]); return p ? [p] : []; })
    .sort((a, b) => (a.tier === b.tier ? b.score - a.score || Math.abs(b.gapPct) - Math.abs(a.gapPct) || a.symbol.localeCompare(b.symbol) : a.tier === "TRADE" ? -1 : 1));
}

// ---- bullish and bearish through the day ----
// After the open a stock is bullish while its latest finished 10-minute candle closed above both
// yesterday's high and the premarket high, bearish while it closed below both lows.
export type Mover = {
  symbol: string; name: string; dir: "LONG" | "SHORT";
  price: number;
  /** Today's move from yesterday's close, percent. */
  changePct: number;
  pd: number; pm: number | null;
  /** The level that had to give way: the higher of the two highs, or the lower of the two lows. */
  level: number;
  /** When the current run of 10-minute closes beyond the level began, in seconds. */
  since: number;
  /** Regular-session prices only. */
  line: number[];
};

export function moverOf(g: Gap, now: number, exact?: DayRange | null): Mover | null {
  const hi = exact ? exact.pdh : g.yHi, lo = exact ? exact.pdl : g.yLo;
  if (hi == null || lo == null) return null;
  const top = Math.max(hi, g.pmHi ?? hi), bottom = Math.min(lo, g.pmLo ?? lo);
  // The closes of finished 10-minute candles: every second 5-minute bar of the session, once it has ended.
  const closes: { c: number; end: number }[] = [];
  for (let i = g.pmCount; i < g.line.length; i++) {
    const t = g.lt[i]!, into = t - g.open;
    if (into >= 0 && into % 600 === 300 && t + 300 <= now) closes.push({ c: g.line[i]!, end: t + 300 });
  }
  const last = closes[closes.length - 1];
  if (!last) return null;
  const dir = last.c > top ? "LONG" : last.c < bottom ? "SHORT" : null;
  if (!dir) return null;
  let k = closes.length - 1;
  while (k > 0 && (dir === "LONG" ? closes[k - 1]!.c > top : closes[k - 1]!.c < bottom)) k--;
  return {
    symbol: g.symbol, name: g.name, dir, price: g.price, changePct: ((g.price - g.prev) / g.prev) * 100,
    pd: dir === "LONG" ? hi : lo, pm: dir === "LONG" ? g.pmHi : g.pmLo, level: dir === "LONG" ? top : bottom,
    since: closes[k]!.end, line: g.line.slice(g.pmCount),
  };
}

/** Bullish stocks with the biggest gain first, bearish with the biggest loss first. */
export function rankMovers(gaps: Gap[], now: number, exact: Record<string, DayRange | undefined> = {}): { bull: Mover[]; bear: Mover[] } {
  const all = gaps.flatMap((g) => { const m = moverOf(g, now, exact[g.symbol]); return m ? [m] : []; });
  return {
    bull: all.filter((m) => m.dir === "LONG").sort((a, b) => b.changePct - a.changePct || a.symbol.localeCompare(b.symbol)),
    bear: all.filter((m) => m.dir === "SHORT").sort((a, b) => a.changePct - b.changePct || a.symbol.localeCompare(b.symbol)),
  };
}
