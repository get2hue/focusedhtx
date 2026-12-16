// How far a price has "loaded" toward breaking its levels, for the watchlist's one pill per ticker. Display only.
export type FourLevels = Record<"PMH" | "PML" | "PDH" | "PDL", number | null>;
export type LevelProgress = {
  long: boolean;
  /** 0 to 1: the price's way from the far side of the levels to the last level on its side; 1 = through every level. */
  fill: number; done: boolean;
  /** Done: the last level it went through and how far past it, percent. Else the next level in the way and how far off. */
  level: "PMH" | "PML" | "PDH" | "PDL"; pct: number;
};

/** `dir` null (no side yet): the side the price sits nearer to. Null without a high and a low to measure between. */
export function levelProgress(price: number, levels: FourLevels, dir: "LONG" | "SHORT" | null): LevelProgress | null {
  const highs = (["PMH", "PDH"] as const).flatMap((n) => (levels[n] == null ? [] : [{ n, p: levels[n] }]));
  const lows = (["PML", "PDL"] as const).flatMap((n) => (levels[n] == null ? [] : [{ n, p: levels[n] }]));
  if (!highs.length || !lows.length || !(price > 0)) return null;
  const top = highs.reduce((a, b) => (b.p > a.p ? b : a)), floor = lows.reduce((a, b) => (b.p < a.p ? b : a));
  if (!(top.p > floor.p)) return null;
  const long = dir ? dir === "LONG" : price >= (top.p + floor.p) / 2;
  const mine = long ? highs : lows, last = long ? top : floor;
  const done = long ? price > top.p : price < floor.p;
  if (done) return { long, fill: 1, done, level: last.n, pct: (Math.abs(price - last.p) / last.p) * 100 };
  // The nearest level still in the way.
  const ahead = mine.filter((l) => (long ? l.p >= price : l.p <= price)).reduce((a, b) => (Math.abs(b.p - price) < Math.abs(a.p - price) ? b : a));
  const way = long ? (price - floor.p) / (top.p - floor.p) : (top.p - price) / (top.p - floor.p);
  return { long, fill: Math.min(0.99, Math.max(0, way)), done, level: ahead.n, pct: (Math.abs(ahead.p - price) / price) * 100 };
}
