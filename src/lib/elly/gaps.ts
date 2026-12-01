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
};

export function gapOf(feed: GapFeed): Gap | null {
  if (!(feed.prev > 0)) return null;
  const line: number[] = [];
  let pm: number | null = null, pmCount = 0, at = 0;
  for (let i = 0; i < feed.t.length; i++) {
    const t = feed.t[i], c = feed.c[i];
    if (typeof t !== "number" || typeof c !== "number" || !(c > 0)) continue;
    if (t < feed.open) { pm = c; pmCount++; }
    line.push(c);
    at = t;
  }
  const first = line[pmCount];
  const ref = pm ?? first;
  const price = line[line.length - 1];
  if (ref == null || price == null) return null;
  return { symbol: feed.symbol, name: feed.name, prev: feed.prev, pm: ref, gapPct: ((ref - feed.prev) / feed.prev) * 100, price, sincePct: ((price - ref) / ref) * 100, line, pmCount, at, yHi: feed.yHi ?? null, yLo: feed.yLo ?? null };
}

export type GapSide = "ALL" | "UP" | "DOWN";
/** Strong gaps only, biggest first whichever way they point. */
export function rankGaps(gaps: Gap[], minPct: number, side: GapSide = "ALL"): Gap[] {
  return gaps
    .filter((g) => Math.abs(g.gapPct) >= minPct && (side === "ALL" || (side === "UP") === g.gapPct > 0))
    .sort((a, b) => Math.abs(b.gapPct) - Math.abs(a.gapPct) || a.symbol.localeCompare(b.symbol));
}

// ---- the morning trade list ----
// The sheet's gate, read before the bell: a stock whose premarket price is already beyond yesterday's
// high is set up for an outside day up (calls only); beyond yesterday's low, an outside day down (puts
// only). Anything still inside yesterday's range is an inside day until it breaks out, so it is left off.
export type Pick = { symbol: string; name: string; dir: "LONG" | "SHORT"; gapPct: number; price: number; level: number; gap: Gap };
export type DayRange = { pdh: number; pdl: number };

/** A pick when the premarket price is outside yesterday's range; `exact` (the exchange's daily bar) wins over the feed's stand-in. */
export function pickOf(g: Gap, exact?: DayRange | null): Pick | null {
  const hi = exact ? exact.pdh : g.yHi, lo = exact ? exact.pdl : g.yLo;
  if (hi == null || lo == null) return null;
  const dir = g.pm > hi ? "LONG" : g.pm < lo ? "SHORT" : null;
  return dir ? { symbol: g.symbol, name: g.name, dir, gapPct: g.gapPct, price: g.pm, level: dir === "LONG" ? hi : lo, gap: g } : null;
}

/** Every stock outside yesterday's range, the biggest gap first. */
export function rankPicks(gaps: Gap[], exact: Record<string, DayRange | undefined> = {}): Pick[] {
  return gaps
    .flatMap((g) => { const p = pickOf(g, exact[g.symbol]); return p ? [p] : []; })
    .sort((a, b) => Math.abs(b.gapPct) - Math.abs(a.gapPct) || a.symbol.localeCompare(b.symbol));
}
