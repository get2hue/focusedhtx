// The Session movers' 15min, 1hr and 4hr mini charts: real 15-minute and hourly bars from the exchange's
// regular sessions, reaching back days and weeks, so each line shows where today's move sits in the bigger
// picture. Each line carries its own trend (display and row order only, never an entry signal).
import { et, type EBar } from "./engine";
import { parseBars } from "./data";

/**
 * How far back each chart reaches: three sessions of 15-minute closes, about two weeks of hourly closes and the
 * whole month of 4-hour closes. A line's trend is its newest price against its own `ema`-period average and that
 * average's direction over `slopeBars`; only the first `rankCount` rows of a list are checked for agreement.
 */
export const MOVER_HISTORY = { m15Bars: 78, hourBars: 70, batch: 6, keepMs: 5 * 60 * 1000, ema: 8, slopeBars: 3, rankCount: 30 } as const;
/** `m15` (three sessions) is what the 15min trend is read from; `today` is the line that chart draws: the newest session only, from its opening price. */
export type MoverHistory = { m15: number[]; today: number[]; h1: number[]; h4: number[] };
export type Trend = "UP" | "DOWN" | "FLAT";
export type Trends = { m15: Trend; h1: Trend; h4: Trend };

/** Hourly closes (the newest `hourBars`) and 4-hour closes (two per session: the first four hours, then the rest). */
export function moverHistory(bars: readonly EBar[], m15Bars: readonly EBar[] = []): MoverHistory {
  const h4 = new Map<string, number>(), dayStart = new Map<string, number>();
  for (const b of bars) {
    const day = et(b.t).day;
    const start = dayStart.get(day) ?? b.t;
    dayStart.set(day, start);
    h4.set(`${day}:${Math.floor((b.t - start) / (4 * 3600))}`, b.c);
  }
  const lastDay = m15Bars.length ? et(m15Bars[m15Bars.length - 1]!.t).day : "", session = m15Bars.filter((b) => et(b.t).day === lastDay);
  const today = session.length ? [session[0]!.o, ...session.map((b) => b.c)] : [];
  return { m15: m15Bars.slice(-MOVER_HISTORY.m15Bars).map((b) => b.c), today, h1: bars.slice(-MOVER_HISTORY.hourBars).map((b) => b.c), h4: [...h4.values()] };
}

/** The same line ending at the newest price, so the chart's last point follows the live quote. */
export function withLive(line: readonly number[], price: number): number[] {
  return line.length && Number.isFinite(price) ? [...line.slice(0, -1), price] : [...line];
}

/** Mini lines are compared as percentage moves from their first displayed price, never as unrelated dollar ranges. */
export function moverLineValues(line: readonly number[]): number[] {
  const first = line[0];
  return first != null && first > 0 && Number.isFinite(first) ? line.map((p) => (p / first - 1) * 100) : [];
}

export type MoverLineScale = { lo: number; hi: number };
/**
 * The percentage axis of one chart, fitted to that chart's own line (zero, the starting price, always included;
 * a move under 1% is not blown up to the full box). Every chart gets its own: a shared axis flattened most rows.
 */
export function moverLineScale(line: readonly number[]): MoverLineScale {
  const values = moverLineValues(line);
  if (!values.length) return { lo: -0.5, hi: 0.5 };
  let lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  if (hi - lo < 1) {
    const mid = (lo + hi) / 2;
    lo = mid - 0.5;
    hi = mid + 0.5;
  }
  const pad = (hi - lo) * 0.12;
  return { lo: lo - pad, hi: hi + pad };
}

/** The highest and lowest price a chart's line reaches, printed on the chart so it can be checked against any other chart. */
export function lineRange(line: readonly number[]): { hi: number; lo: number } | null {
  const real = line.filter((p) => Number.isFinite(p) && p > 0);
  return real.length ? { hi: Math.max(...real), lo: Math.min(...real) } : null;
}

/** The ticker a downloaded feed says it carries. */
export function feedSymbol(feed: unknown): string | null {
  const symbol = (feed as { chart?: { result?: { meta?: { symbol?: unknown } }[] } } | null | undefined)?.chart?.result?.[0]?.meta?.symbol;
  return typeof symbol === "string" ? symbol.toUpperCase() : null;
}

/**
 * Tickers whose hourly prices are point for point those of another ticker. Two stocks never trade at the same
 * prices for two weeks, so such a pair is a mixed-up download: none of them is drawn, all are asked for again.
 */
export function copiedHistories(histories: ReadonlyMap<string, MoverHistory>): string[] {
  const seen = new Map<string, string>(), out = new Set<string>();
  for (const [symbol, h] of histories) {
    if (h.h1.length < 5) continue;
    const key = h.h1.join(","), first = seen.get(key);
    if (first) { out.add(first); out.add(symbol); } else seen.set(key, symbol);
  }
  return [...out];
}

/**
 * One line's trend: UP when the newest price is above the line's moving average and the average is rising,
 * DOWN when it is below a falling average, FLAT (neither) for anything in between or too little history.
 */
export function trendOf(line: readonly number[]): Trend {
  const { ema, slopeBars } = MOVER_HISTORY;
  if (line.length <= slopeBars + 1) return "FLAT";
  const k = 2 / (ema + 1), avg: number[] = [];
  line.forEach((p, i) => avg.push(i ? p * k + avg[i - 1]! * (1 - k) : p));
  const last = line.at(-1)!, now = avg.at(-1)!, before = avg[avg.length - 1 - slopeBars]!;
  return last > now && now > before ? "UP" : last < now && now < before ? "DOWN" : "FLAT";
}

/** The three lines' trends with the newest price as each line's last point. */
export function trendsOf(history: MoverHistory, price: number): Trends {
  return { m15: trendOf(withLive(history.m15, price)), h1: trendOf(withLive(history.h1, price)), h4: trendOf(withLive(history.h4, price)) };
}

/** The side all three timeframes agree on, or null when any one differs or is neither. */
export function alignedDir(t: Trends | null): "LONG" | "SHORT" | null {
  if (!t || t.m15 !== t.h1 || t.h1 !== t.h4) return null;
  return t.m15 === "UP" ? "LONG" : t.m15 === "DOWN" ? "SHORT" : null;
}

/**
 * Top setups first: among the first `rankCount` rows, those whose three timeframes are all bullish or all bearish
 * move to the front. Nothing is removed: every other row stays listed in the order the filters and sort gave it.
 */
export function liftAligned<T extends { symbol: string }>(rows: readonly T[], trends: (symbol: string) => Trends | null): T[] {
  const head = rows.slice(0, MOVER_HISTORY.rankCount), top = (r: T) => alignedDir(trends(r.symbol)) !== null;
  return [...head.filter(top), ...head.filter((r) => !top(r)), ...rows.slice(MOVER_HISTORY.rankCount)];
}

const cache = new Map<string, { at: number; data: MoverHistory | null }>();
export function knownMoverHistory(symbol: string): MoverHistory | null { return cache.get(symbol)?.data ?? null; }

/** Loads the hourly history still missing or old, a few stocks per request; a failed batch is retried on the next call. */
export async function loadMoverHistory(symbols: readonly string[]): Promise<void> {
  const now = Date.now();
  const need = [...new Set(symbols)].filter((s) => { const hit = cache.get(s); return !hit || now - hit.at > MOVER_HISTORY.keepMs; });
  const batches: string[][] = [];
  for (let i = 0; i < need.length; i += MOVER_HISTORY.batch) batches.push(need.slice(i, i + MOVER_HISTORY.batch));
  await Promise.all(batches.map(async (batch) => {
    try {
      const resp = await fetch(`/api/public/yahoo?symbols=${encodeURIComponent(batch.join(","))}&ranges=elly-h,elly-15`);
      if (!resp.ok) return;
      const json = (await resp.json()) as { feeds?: Record<string, Record<string, unknown>> };
      for (const sym of batch) {
        try {
          const feeds = json.feeds?.[sym];
          // A reply that names another ticker is never drawn under this one.
          if ([feeds?.["elly-h"], feeds?.["elly-15"]].some((f) => { const named = feedSymbol(f); return named !== null && named !== sym.toUpperCase(); })) continue;
          let m15: EBar[] = [];
          try { m15 = parseBars(feeds?.["elly-15"]); } catch { /* no 15-minute bars: that chart stays empty */ }
          cache.set(sym, { at: Date.now(), data: moverHistory(parseBars(feeds?.["elly-h"]), m15) });
        } catch { /* no bars for this stock: asked again next time */ }
      }
    } catch { /* the next page turn or refresh asks again */ }
  }));
  const known = new Map<string, MoverHistory>();
  for (const [symbol, hit] of cache) if (hit.data) known.set(symbol, hit.data);
  for (const symbol of copiedHistories(known)) cache.delete(symbol);
}
