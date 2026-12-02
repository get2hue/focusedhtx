import { ELLY_CONFIG } from "./config";
import type { DayRange, Gap } from "./gaps";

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
};

export function liveOf(g: Gap, now: number, exact?: DayRange | null): Live | null {
  const hi = exact ? exact.pdh : g.yHi, lo = exact ? exact.pdl : g.yLo;
  if (hi == null || lo == null || g.pmHi == null || g.pmLo == null) return null;
  // Finished 10-minute closes since the start of premarket; the 8 EMA runs over all of them.
  const k = 2 / (ELLY_CONFIG.emaFast + 1);
  let ema: number | null = null, count = 0, last: number | null = null, slot: number | null = null, close = 0;
  const commit = () => {
    if (slot == null || g.open + (slot + 1) * 600 > now) return;
    ema = ema == null ? close : ema + k * (close - ema);
    count++;
    last = slot >= 0 ? close : null;
  };
  for (let i = 0; i < g.line.length; i++) {
    const s = Math.floor((g.lt[i]! - g.open) / 600);
    if (s !== slot) { commit(); slot = s; }
    close = g.line[i]!;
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
  const fromEmaPct = ((long ? g.price - e : e - g.price) / e) * 100;
  const tier = passed === 3 ? "GO" : "WATCH";
  return {
    symbol: g.symbol, name: g.name, dir, tier, price: g.price, changePct: ((g.price - g.prev) / g.prev) * 100, gapPct: g.gapPct,
    pd: long ? hi : lo, pm: long ? g.pmHi : g.pmLo, ema8: e, outOfMiddle, outsideDay, emaAgrees, fromEmaPct,
    atEma: tier === "GO" && Math.abs(fromEmaPct) <= ELLY_CONFIG.readyPct * 100,
  };
}

/** GO first (at the 8 EMA, then the closest to it), then WATCH with the biggest movers first. */
export function rankLive(gaps: Gap[], now: number, exact: Record<string, DayRange | undefined> = {}): Live[] {
  return gaps
    .flatMap((g) => { const l = liveOf(g, now, exact[g.symbol]); return l ? [l] : []; })
    .sort((a, b) => (a.tier !== b.tier ? (a.tier === "GO" ? -1 : 1)
      : a.tier === "GO" ? Number(b.atEma) - Number(a.atEma) || Math.abs(a.fromEmaPct) - Math.abs(b.fromEmaPct) || a.symbol.localeCompare(b.symbol)
      : Math.abs(b.changePct) - Math.abs(a.changePct) || a.symbol.localeCompare(b.symbol)));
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
