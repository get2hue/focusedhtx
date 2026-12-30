// Price feed for the Potter page. Extended hours are always requested: the strategy does not work
// on regular-hours-only data. Downloads are kept for ten minutes so repeat scans are fast and the
// price source is not hammered.
import { cleanBars, withHalfHours, type Bar } from "./engine";
import { marketHistoryTtl } from "../market-data-check";
import { onPriceHeal } from "../data-heartbeat";
import { priceBatches, PRICE_BATCH_SYMBOLS } from "../market-batch";
import { guardNoSource, knownNoSource } from "../no-source";

const KEEP_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; bars: Bar[] }>();
// Self-heal: a repaired feed is read again instead of the kept copy.
onPriceHeal(({ symbol, range }) => { cache.delete(`${symbol}:${range}`); });

type Chart = { chart?: { result?: { timestamp?: number[]; indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[] }[] } }[] } };

export function parseChart(json: unknown): Bar[] {
  const res = (json as Chart)?.chart?.result?.[0];
  const q = res?.indicators?.quote?.[0];
  const ts = res?.timestamp;
  if (!ts || !q) throw new Error("No price bars");
  const out: Bar[] = [];
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if (typeof t === "number" && typeof o === "number" && typeof h === "number" && typeof l === "number" && typeof c === "number") out.push({ t, o, h, l, c });
  }
  if (!out.length) throw new Error("No price bars");
  return out;
}

/** A download that does not answer is given up on, so one stuck request cannot hold a whole scan. */
const TIMEOUT_MS = 15_000;
export type Range = "potter-h" | "potter-30" | "potter-m" | "potter-mo" | "matty-d";
/** Feeds that arrived in a batch and are waiting for the scan to read them. */
const waiting = new Map<string, unknown>();
/** Takes a feed that came in a batch (once); undefined when it has to be downloaded by itself. */
export function takePreloaded(symbol: string, range: Range): unknown {
  const key = `${symbol}:${range}`, hit = waiting.get(key);
  waiting.delete(key);
  return hit;
}
/** Stocks per batch request; the price route allows no more. */
export const BATCH = PRICE_BATCH_SYMBOLS;
/** Downloads these feeds for several stocks in one request. Whatever is missing afterwards is
 *  downloaded stock by stock, so a failed batch only costs time. */
export async function preload(symbols: readonly string[], ranges: readonly Range[], have: (symbol: string, range: Range) => boolean = () => false, fresh = false): Promise<void> {
  const need = symbols.filter((sym) => !knownNoSource(sym) && ranges.some((r) => !have(sym, r) && !isFresh(`${sym}:${r}`)));
  if (!need.length) return;
  // Oversized callers are split here, not rejected and retried ticker by ticker. Sequential batches keep outbound work bounded.
  for (const batch of priceBatches(need, ranges)) {
    try {
      const resp = await fetch(`/api/public/yahoo?symbols=${encodeURIComponent(batch.symbols.join(","))}&ranges=${batch.ranges.join(",")}${fresh ? "&fresh=1" : ""}`, { signal: AbortSignal.timeout(TIMEOUT_MS * 2) });
      if (!resp.ok) continue;
      const json = (await resp.json()) as { feeds?: Record<string, Record<string, unknown>> };
      for (const [sym, feeds] of Object.entries(json.feeds ?? {})) for (const [r, chart] of Object.entries(feeds)) if (chart) waiting.set(`${sym}:${r}`, chart);
    } catch { /* each missing stock is then downloaded by itself */ }
  }
}
const isFresh = (key: string) => { const hit = cache.get(key); return Boolean(hit && Date.now() - hit.at < marketHistoryTtl()); };

async function load(symbol: string, range: "potter-h" | "potter-30" | "potter-m" | "potter-mo"): Promise<Bar[]> {
  const key = `${symbol}:${range}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < marketHistoryTtl()) return hit.bars;
  // A ticker the source no longer trades is not asked for again on every scan.
  guardNoSource(symbol);
  let json = takePreloaded(symbol, range);
  if (json === undefined) {
    const resp = await fetch(`/api/public/yahoo?symbol=${encodeURIComponent(symbol)}&range=${range}&custom=1`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (resp.status === 404) guardNoSource(symbol, await resp.json().catch(() => null));
    if (!resp.ok) throw new Error(`Prices for ${symbol} could not be loaded`);
    json = await resp.json();
  }
  guardNoSource(symbol, json);
  const parsed = parseChart(json);
  // Monthly OHLC contains real multi-week swings, not isolated intraday prints.
  const bars = range === "potter-mo" ? parsed : cleanBars(parsed);
  cache.set(key, { at: Date.now(), bars });
  return bars;
}

export const loadHourly = (symbol: string) => load(symbol, "potter-h");
/** Sixty days of half-hour bars: with them the recent candles start on the hour, as on a charting platform. */
export const loadHalfHour = (symbol: string) => load(symbol, "potter-30");
export const loadFiveMinute = (symbol: string) => load(symbol, "potter-m");
/** Twenty years of the exchange's monthly bars, for the Monthly timeframe. */
export const loadMonthly = (symbol: string) => load(symbol, "potter-mo");

/** Keep the stock scanner and Review on identical inputs; each batch stays within the route's two-range limit. */
export async function preloadStockInputs(symbols: readonly string[]): Promise<void> {
  await preload(symbols, ["potter-h", "potter-30"]);
  await preload(symbols, ["potter-m", "potter-mo"]);
}

export async function loadStockInputs(symbol: string): Promise<{ hourly: Bar[]; fine: Bar[]; monthly: Bar[] }> {
  const [coarse, halves, fine, monthly] = await Promise.all([
    loadHourly(symbol), loadHalfHour(symbol).catch(() => []),
    loadFiveMinute(symbol).catch(() => []), loadMonthly(symbol).catch(() => []),
  ]);
  return { hourly: withHalfHours(coarse, halves), fine, monthly };
}

/** The candle feeds a confirming close is read from, downloaded again past every kept copy: the page's re-read of the few tickers about to enter. */
export async function refreshStockInputs(symbols: readonly string[]): Promise<void> {
  const ranges = ["potter-h", "potter-30", "potter-m"] as const;
  for (const sym of symbols) for (const r of ranges) cache.delete(`${sym}:${r}`);
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += BATCH) chunks.push(symbols.slice(i, i + BATCH));
  await Promise.all(chunks.map(async (chunk) => {
    await preload(chunk, ["potter-h", "potter-30"], undefined, true);
    await preload(chunk, ["potter-m"], undefined, true);
  }));
}
