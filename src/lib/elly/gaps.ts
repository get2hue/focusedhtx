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
  return { symbol: feed.symbol, name: feed.name, prev: feed.prev, pm: ref, gapPct: ((ref - feed.prev) / feed.prev) * 100, price, sincePct: ((price - ref) / ref) * 100, line, pmCount, at };
}

export type GapSide = "ALL" | "UP" | "DOWN";
/** Strong gaps only, biggest first whichever way they point. */
export function rankGaps(gaps: Gap[], minPct: number, side: GapSide = "ALL"): Gap[] {
  return gaps
    .filter((g) => Math.abs(g.gapPct) >= minPct && (side === "ALL" || (side === "UP") === g.gapPct > 0))
    .sort((a, b) => Math.abs(b.gapPct) - Math.abs(a.gapPct) || a.symbol.localeCompare(b.symbol));
}
