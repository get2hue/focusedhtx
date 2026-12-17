// Sketch's price history: Yahoo Finance candles (open, high, low, close), kept for 30 minutes in sketch_price_cache.
// The cache is read and written once per batch so a scan stays within the server's request budget.
import { z } from "zod";
import type { Candle, Timeframe } from "./patterns";
import { resample4H } from "./patterns";

const CACHE_MS = 30 * 60 * 1000;
const candleSchema = z.array(z.object({ time: z.number(), open: z.number().positive(), high: z.number().positive(), low: z.number().positive(), close: z.number().positive() }));
const INTERVAL: Record<Timeframe, string> = { "4H": "60m", Daily: "1d", Weekly: "1wk", Monthly: "1mo" };
const RANGE: Record<Timeframe, string> = { "4H": "730d", Daily: "2y", Weekly: "5y", Monthly: "max" };

export async function fromYahoo(ticker: string, timeframe: Timeframe): Promise<Candle[]> {
  const now = new Date(), first = new Date(now);
  first.setUTCFullYear(first.getUTCFullYear() - 25);
  const period = timeframe === "Monthly" ? `period1=${Math.floor(first.getTime() / 1000)}&period2=${Math.floor(now.getTime() / 1000)}` : `range=${RANGE[timeframe]}`;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${INTERVAL[timeframe]}&${period}&includePrePost=false`;
  const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(response.status === 429 ? "Yahoo Finance is temporarily limiting requests." : `Yahoo Finance could not provide ${ticker} (${response.status}).`);
  const raw = (await response.json()) as { chart: { result: { timestamp?: number[]; indicators: { quote: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close: (number | null)[] }[] } }[] | null } };
  const result = raw.chart.result?.[0];
  if (!result) throw new Error(`No Yahoo Finance data for ${ticker}.`);
  const q = result.indicators.quote[0];
  const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v > 0;
  const candles = (result.timestamp ?? []).flatMap((time, i) => {
    const close = q?.close[i], open = q?.open?.[i] ?? close, high = q?.high?.[i] ?? close, low = q?.low?.[i] ?? close;
    // A wick can never sit inside the body: bad prints are widened to the open and close.
    return ok(close) && ok(open) && ok(high) && ok(low) ? [{ time, open, high: Math.max(high, open, close), low: Math.min(low, open, close), close }] : [];
  });
  return timeframe === "4H" ? resample4H(candles) : candles;
}

export type SeriesResult = { ticker: string; candles: Candle[] } | { ticker: string; error: string };

/** Price history for a group of tickers: fresh cached copies first, Yahoo for the rest (12 at a time). */
export async function fetchSeriesMany(list: readonly string[], timeframe: Timeframe): Promise<SeriesResult[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const key = (t: string) => `${t}:${timeframe}`;
  const found = new Map<string, Candle[]>();
  const { data: cached } = await supabaseAdmin.from("sketch_price_cache").select("cache_key,candles,fetched_at").in("cache_key", list.map(key));
  for (const row of cached ?? []) {
    if (Date.now() - Date.parse(row.fetched_at) >= CACHE_MS) continue;
    const parsed = candleSchema.safeParse(row.candles);
    if (parsed.success) found.set(row.cache_key, parsed.data);
  }
  const missing = list.filter((t) => !found.has(key(t)));
  const fresh: { cache_key: string; candles: Candle[]; fetched_at: string }[] = [];
  const errors = new Map<string, string>();
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(12, missing.length) }, async () => {
    while (cursor < missing.length) {
      const ticker = missing[cursor++]!;
      try {
        const candles = await fromYahoo(ticker, timeframe);
        found.set(key(ticker), candles);
        fresh.push({ cache_key: key(ticker), candles, fetched_at: new Date().toISOString() });
      } catch (e) { errors.set(ticker, e instanceof Error ? e.message : "Price data unavailable."); }
    }
  }));
  if (fresh.length) {
    const { error } = await supabaseAdmin.from("sketch_price_cache").upsert(fresh);
    if (error) console.error("Sketch price cache write failed", error.message);
  }
  return list.map((ticker) => { const candles = found.get(key(ticker)); return candles ? { ticker, candles } : { ticker, error: errors.get(ticker) ?? "Price data unavailable." }; });
}
