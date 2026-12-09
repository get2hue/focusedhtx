import { ELLY_CONFIG } from "./config";
import type { DayRange, Gap, Pick } from "./gaps";

// ---- live setups across the whole list ----
// The sheet's three gates, read from each stock's latest finished 10-minute close in the scan feed:
// out of the middle (beyond the premarket range), outside day (beyond yesterday's range) and the
// 8 EMA agreeing. All three = GO (wait for the pullback, never the break itself); two = WATCH.
// This is a list to pick charts from: the entry itself is called by the engine once a chart is open.
export type Live = {
  symbol: string; name: string; dir: "LONG" | "SHORT"; tier: "GO" | "WATCH";
  price: number;
  /** Today's move from yesterday's close and the fixed premarket gap, percent. */
  changePct: number; gapPct: number;
  /** Yesterday's and the premarket level on the trade's side, and the 8 EMA of 10-minute closes. */
  pd: number; pm: number; ema8: number;
  outOfMiddle: boolean; outsideDay: boolean; emaAgrees: boolean;
  /** Percent the price sits beyond the 8 EMA on the trade's side; negative on the wrong side of it. */
  fromEmaPct: number;
  /** GO only: the price is back at the 8 EMA (the pullback), not floating away from it. */
  atEma: boolean;
  /** The pullback this stock offers now: L = retest of the broken level, E = tap of the 8 EMA; with the price to watch. */
  setup: "L" | "E"; trigger: number; triggerName: "PDH" | "PDL" | "PMH" | "PML" | "8 EMA";
  /** Percent the newest price sits past that trigger on the trade's side. */
  fromPct: number;
  /** FRESH = at the trigger now (the pullback); WAIT = extended, let it come back; BACK = the newest price gave a gate back. */
  status: "FRESH" | "WAIT" | "BACK";
  /** Why a stock is not GO, in a few words; empty for GO. */
  miss: string;
  /** How many of the three gates pass on the newest price. */
  gates: number;
  /** Rough guides from 5-minute closes (the chart has the exact ones): the last finished 10-minute candle's far side, and the day's high or low. */
  stop: number | null; target: number | null;
};

export function liveOf(g: Gap, now: number, exact?: DayRange | null): Live | null {
  const hi = exact ? exact.pdh : g.yHi, lo = exact ? exact.pdl : g.yLo;
  if (hi == null || lo == null || g.pmHi == null || g.pmLo == null) return null;
  // Finished 10-minute closes since the start of premarket; the 8 EMA runs over all of them.
  const k = 2 / (ELLY_CONFIG.emaFast + 1);
  let ema: number | null = null, count = 0, last: number | null = null, slot: number | null = null, close = 0;
  let cLo = Infinity, cHi = -Infinity, lastLo: number | null = null, lastHi: number | null = null, dayHi = -Infinity, dayLo = Infinity;
  const commit = () => {
    if (slot == null || g.open + (slot + 1) * 600 > now) return;
    ema = ema == null ? close : ema + k * (close - ema);
    count++;
    last = slot >= 0 ? close : null;
    lastLo = slot >= 0 ? cLo : null; lastHi = slot >= 0 ? cHi : null;
  };
  for (let i = 0; i < g.line.length; i++) {
    const s = Math.floor((g.lt[i]! - g.open) / 600), v = g.line[i]!;
    // A candle opens where the one before it closed, so that price is part of its range.
    if (s !== slot) { commit(); slot = s; cLo = cHi = i > 0 ? g.line[i - 1]! : v; }
    close = v;
    cLo = Math.min(cLo, v); cHi = Math.max(cHi, v);
    if (g.lt[i]! >= g.open) { dayHi = Math.max(dayHi, v); dayLo = Math.min(dayLo, v); }
  }
  commit();
  const c: number | null = last, e: number | null = ema;
  if (c == null || e == null || count < ELLY_CONFIG.live.minCandles) return null;
  const up = c > hi, down = c < lo, above = c > g.pmHi, below = c < g.pmLo;
  const dir = up ? "LONG" : down ? "SHORT" : above ? "LONG" : below ? "SHORT" : null;
  if (!dir) return null;
  const long = dir === "LONG";
  const outsideDay = long ? up : down, outOfMiddle = long ? above : below, emaAgrees = long ? c > e : c < e;
  const passed = Number(outsideDay) + Number(outOfMiddle) + Number(emaAgrees);
  if (passed < 2) return null;
  const p = g.price, tol = ELLY_CONFIG.readyPct * 100, sign = long ? 1 : -1;
  const pd = long ? hi : lo, pm = long ? g.pmHi : g.pmLo;
  const fromEmaPct = ((long ? p - e : e - p) / e) * 100;
  // The level a retest comes back to is the last one broken: the one nearest the price.
  const level = long ? Math.max(pd, pm) : Math.min(pd, pm);
  const levelName = level === pd ? (long ? "PDH" : "PDL") : long ? "PMH" : "PML";
  const fromLevelPct = (sign * (p - level) / level) * 100;
  const atLevel = Math.abs(fromLevelPct) <= tol, atEma = Math.abs(fromEmaPct) <= tol;
  // The newest price can give a gate back before the 10-minute candle closes: that is no longer a GO.
  const inMiddle = sign * (p - pm) < 0 && Math.abs((p - pm) / pm) * 100 > tol;
  const backInside = sign * (p - pd) < 0 && Math.abs((p - pd) / pd) * 100 > tol;
  const lostEma = fromEmaPct < 0 && !atEma && !atLevel;
  const passed3 = passed === 3;
  // A stop the price is already through is no stop: the chart gives the real one.
  const rawStop: number | null = long ? lastLo : lastHi;
  const back = passed3 && (inMiddle || backInside || lostEma);
  const miss = !outsideDay ? "Inside day · chop" : !outOfMiddle ? "In the middle" : !emaAgrees ? "8 EMA against"
    : inMiddle ? "Back in the middle" : backInside ? `Back ${long ? "under" : "over"} ${long ? "PDH" : "PDL"}` : lostEma ? `Lost the 8 EMA — no ${long ? "calls" : "puts"}` : "";
  const tier = passed3 && !back ? "GO" : "WATCH";
  // The pullback on offer: the level retest when the price is at the level, otherwise the 8 EMA tap
  // (whichever of the two the price would reach first when it is extended).
  const useLevel = atLevel || (!atEma && sign * (level - e) > 0 && fromLevelPct > 0);
  return {
    symbol: g.symbol, name: g.name, dir, tier, price: p, changePct: ((p - g.prev) / g.prev) * 100, gapPct: g.gapPct,
    pd, pm, ema8: e, outOfMiddle, outsideDay, emaAgrees, fromEmaPct,
    atEma: tier === "GO" && atEma,
    setup: useLevel ? "L" : "E", trigger: useLevel ? level : e, triggerName: useLevel ? levelName : "8 EMA",
    fromPct: useLevel ? fromLevelPct : fromEmaPct,
    status: tier !== "GO" ? "BACK" : atLevel || atEma ? "FRESH" : "WAIT",
    miss, gates: passed - (back ? 1 : 0),
    stop: rawStop != null && sign * (p - rawStop) > 0 ? rawStop : null, target: Number.isFinite(dayHi) ? (long ? dayHi : dayLo) : null,
  };
}

/** GO first (the pullbacks on offer now, then the closest to one), then WATCH with the biggest movers first. */
export function rankLive(gaps: Gap[], now: number, exact: Record<string, DayRange | undefined> = {}): Live[] {
  return gaps
    .flatMap((g) => { const l = liveOf(g, now, exact[g.symbol]); return l ? [l] : []; })
    .sort((a, b) => (a.tier !== b.tier ? (a.tier === "GO" ? -1 : 1)
      : a.tier === "GO" ? Number(b.status === "FRESH") - Number(a.status === "FRESH") || Math.abs(a.fromPct) - Math.abs(b.fromPct) || a.symbol.localeCompare(b.symbol)
      : Math.abs(b.changePct) - Math.abs(a.changePct) || a.symbol.localeCompare(b.symbol)));
}

// ---- which stocks the board follows by itself ----
// Entries are only called for stocks on the board, so it must hold the stocks that are really moving.
// Before the bell that is the best morning picks. Once the session is open it is every stock beyond both
// its premarket range and yesterday's range, the biggest move of the day first: those two gates hold
// still while the 8 EMA gate flips minute to minute, so a trending stock stays put through its pullbacks.
// Morning picks fill whatever room is left.
export function boardOf(trade: readonly Pick[], live: readonly Live[], count: number): string[] {
  const moving = live.filter((l) => l.outsideDay && l.outOfMiddle)
    .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct) || a.symbol.localeCompare(b.symbol));
  return [...new Set([...moving.map((l) => l.symbol), ...trade.map((p) => p.symbol)])].slice(0, count);
}

// ---- the market read at the top of the page ----
// SPY and QQQ against their own premarket range: both inside = the middle = chop. It is a read of the
// day only; it never blocks or changes a signal.
export type IndexRead = { symbol: string; price: number | null; pmh: number | null; pml: number | null; pdh: number | null; pdl: number | null };
export type Market = { tone: "CHOP" | "UP" | "DOWN" | "MIXED"; title: string; why: string; how: string };

export function marketRead(rows: IndexRead[]): Market | null {
  const seen: { symbol: string; price: number; side: "above" | "below" | "middle"; outside: boolean }[] = [];
  for (const r of rows) {
    if (r.price == null || r.pmh == null || r.pml == null) return null;
    const side = r.price > r.pmh ? "above" : r.price < r.pml ? "below" : "middle";
    seen.push({ symbol: r.symbol, price: r.price, side, outside: side === "above" ? r.pdh != null && r.price > r.pdh : side === "below" ? r.pdl != null && r.price < r.pdl : false });
  }
  if (!seen.length) return null;
  const names = seen.map((s) => `${s.symbol} ${s.price.toFixed(2)}`).join(" and "), both = seen.length > 1 ? "are both" : "is";
  const all = (side: string) => seen.every((s) => s.side === side), outside = seen.every((s) => s.outside);
  if (all("middle")) return { tone: "CHOP", title: "Chop", why: `${names} ${both} inside the premarket high/low range.`, how: "The middle is no trade. Wait for a break of the premarket range, then the pullback." };
  if (all("above")) return { tone: "UP", title: "Trend up", why: `${names} ${both} above the premarket high${outside ? " and yesterday's high" : ", still inside yesterday's range"}.`, how: "Calls only on stocks that pass all three gates. Enter on the pullback to the level or the 8 EMA, never the break." };
  if (all("below")) return { tone: "DOWN", title: "Trend down", why: `${names} ${both} below the premarket low${outside ? " and yesterday's low" : ", still inside yesterday's range"}.`, how: "Puts only on stocks that pass all three gates. Enter on the pullback to the level or the 8 EMA, never the break." };
  const word = { above: "above its premarket high", below: "below its premarket low", middle: "in the middle" };
  return { tone: "MIXED", title: "Mixed", why: `${seen.map((s) => `${s.symbol} ${s.price.toFixed(2)} is ${word[s.side]}`).join(", ")}.`, how: "Be picky: only stocks out of their own middle with the 8 EMA agreeing." };
}

// ---- ripe now: every stock that meets the sheet, premarket gappers first ----
// The top of the page. After the open: every stock that passes all three gates on the newest price (a live GO).
// Before the open: every stock whose premarket price is already beyond yesterday's high or low (a TRADE pick).
// Stocks that gapped at least `minGap` percent the way they trade (`gapper`) lead; within each group the ones
// at the pullback now come first, then the biggest gap. A gapper still beyond both levels whose last 10-minute close dipped just across the 8 EMA
// (within `ripe.tapPct`) is listed as TAP: that is the E-entry pullback in progress, not a broken trend, so
// it waits for the higher low (calls) or rejection wick (puts). A list to open charts from; the entry itself is still called by the engine on the chart.
export type Ripe = {
  symbol: string; name: string; dir: "LONG" | "SHORT"; gapPct: number; price: number; changePct: number;
  /** FRESH = at the level or 8 EMA now; TAP = dipped just across the 8 EMA, still beyond both levels; WAIT = all gates pass but extended; PRE = before the open. */
  status: "FRESH" | "TAP" | "WAIT" | "PRE";
  /** Gapped at least the minimum the way it trades: these lead the list. */
  gapper: boolean;
  live: Live | null; pick: Pick | null;
};
const RIPE_ORDER = { FRESH: 0, TAP: 1, WAIT: 2, PRE: 3 } as const;

/** FRESH / TAP / WAIT for a live row, or null when it is not ripe. */
function ripeStatus(l: Live): "FRESH" | "TAP" | "WAIT" | null {
  if (l.tier === "GO") return l.status === "FRESH" ? "FRESH" : "WAIT";
  const sign = l.dir === "LONG" ? 1 : -1;
  const holds = sign * (l.price - l.pd) > 0 && sign * (l.price - l.pm) > 0;
  return l.outsideDay && l.outOfMiddle && !l.emaAgrees && holds && l.fromEmaPct >= -ELLY_CONFIG.ripe.tapPct ? "TAP" : null;
}

export function rankRipe(picks: readonly Pick[], live: readonly Live[], minGap: number, sessionOpen: boolean): Ripe[] {
  const gapped = (dir: "LONG" | "SHORT", gap: number) => (dir === "LONG" ? gap >= minGap : gap <= -minGap);
  const bySym = new Map(picks.map((p) => [p.symbol, p]));
  const out: Ripe[] = sessionOpen
    ? live.flatMap((l) => {
        const status = ripeStatus(l);
        return status ? [{ symbol: l.symbol, name: l.name, dir: l.dir, gapPct: l.gapPct, price: l.price, changePct: l.changePct, status, gapper: gapped(l.dir, l.gapPct), live: l, pick: bySym.get(l.symbol) ?? null }] : [];
      })
    : picks.filter((p) => p.tier === "TRADE").map((p) => ({
        symbol: p.symbol, name: p.name, dir: p.dir, gapPct: p.gapPct, price: p.gap.price, changePct: ((p.gap.price - p.gap.prev) / p.gap.prev) * 100,
        status: "PRE", gapper: gapped(p.dir, p.gapPct), live: null, pick: p,
      }));
  // Gappers by the size of the gap; the rest by the size of the day's move.
  const size = (r: Ripe) => Math.abs(r.gapper ? r.gapPct : r.changePct);
  return out.sort((a, b) => Number(b.gapper) - Number(a.gapper) || RIPE_ORDER[a.status] - RIPE_ORDER[b.status] || size(b) - size(a) || a.symbol.localeCompare(b.symbol));
}

// ---- what to trade today: every ripe stock still moving its way, the most lined-up first ----
// A stock qualifies when it is ripe and still going its way: a gapper must be running beyond its gap, a
// stock that did not gap must be up (calls) or down (puts) on the day. Before the open: every TRADE pick
// that gapped or holds its side of the premarket range. The market read never vetoes a direction.
// `strengthOf` counts how many of the sheet's own conditions line up; it orders the list and is shown as
// "n of m lined up" — a count, never a win rate.
export type Strength = { score: number; of: number; checks: { label: string; ok: boolean }[] };
export function strengthOf(r: Ripe, tone: Market["tone"] | null): Strength {
  const sign = r.dir === "LONG" ? 1 : -1, l = r.live;
  const withMarket = { label: "Market agrees", ok: tone === (r.dir === "LONG" ? "UP" : "DOWN") };
  const gapped = { label: `Gapped ${ELLY_CONFIG.gapMinPct}%+`, ok: r.gapper };
  const checks = r.status === "PRE"
    ? [gapped, { label: "Holding its premarket side", ok: (r.pick?.hold ?? 0) >= ELLY_CONFIG.pick.holdMin }]
    : [
        { label: "At the pullback", ok: r.status === "FRESH" || r.status === "TAP" },
        { label: "Near the 8 EMA", ok: l != null && Math.abs(l.fromEmaPct) <= ELLY_CONFIG.best.nearEmaPct },
        gapped,
        { label: "Extending past the gap", ok: sign * (r.changePct - r.gapPct) > 0 },
        withMarket,
      ];
  return { score: checks.filter((c) => c.ok).length, of: checks.length, checks };
}

export function bestOf(ripe: readonly Ripe[], tone: Market["tone"] | null): Ripe[] {
  const sign = (r: Ripe) => (r.dir === "LONG" ? 1 : -1);
  const score = new Map(ripe.map((r) => [r, strengthOf(r, tone).score]));
  const { minScore, minScorePre } = ELLY_CONFIG.best;
  return ripe
    .filter((r) => r.status === "PRE"
      ? r.gapper || (r.pick?.hold ?? 0) >= ELLY_CONFIG.pick.holdMin
      : r.gapper ? sign(r) * (r.changePct - r.gapPct) > 0 : sign(r) * r.changePct > 0)
    // Keep the four-condition floor, but do not require a gap or index agreement for a clean
    // pullback: both price gates, the EMA tap and continued movement matter more than those bonuses.
    .filter((r) => (score.get(r) ?? 0) >= (r.status === "PRE" ? minScorePre : minScore)
      || (r.status !== "PRE" && (r.status === "FRESH" || r.status === "TAP")
        && r.live != null && r.live.outsideDay && r.live.outOfMiddle
        && Math.abs(r.live.fromEmaPct) <= ELLY_CONFIG.best.nearEmaPct
        && sign(r) * (r.changePct - r.gapPct) > 0))
    .sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0)
      || RIPE_ORDER[a.status] - RIPE_ORDER[b.status]
      || (a.status === "PRE" ? (b.pick?.score ?? 0) - (a.pick?.score ?? 0) : sign(b) * b.changePct - sign(a) * a.changePct)
      || a.symbol.localeCompare(b.symbol));
}
