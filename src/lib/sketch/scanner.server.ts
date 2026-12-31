// Sketch's price history: Yahoo Finance candles (open, high, low, close), kept for 30 minutes in sketch_price_cache.
// The cache is read and written once per batch so a scan stays within the server's request budget.
import { z } from "zod";
import type { Candle, Timeframe } from "./patterns";
import { resample4H } from "./patterns";
import { auditYahooCandles, marketHistoryTtl } from "../market-data-check";
import { verifiedYahooChart } from "../verified-yahoo.server";

const CACHE_MS = 30 * 60 * 1000;
const candleSchema = z.array(z.object({ time: z.number(), open: z.number().positive(), high: z.number().positive(), low: z.number().positive(), close: z.number().positive() }));
const INTERVAL: Record<Timeframe, string> = { "4H": "60m", Daily: "1d", Weekly: "1wk", Monthly: "1mo" };
const RANGE: Record<Timeframe, string> = { "4H": "730d", Daily: "2y", Weekly: "5y", Monthly: "max" };

export async function fromYahoo(ticker: string, timeframe: Timeframe): Promise<Candle[]> {
  const now = new Date(), first = new Date(now);
  first.setUTCFullYear(first.getUTCFullYear() - 25);
  const period = timeframe === "Monthly" ? `period1=${Math.floor(first.getTime() / 1000)}&period2=${Math.floor(now.getTime() / 1000)}` : `range=${RANGE[timeframe]}`;
  const { json } = await verifiedYahooChart(ticker, `interval=${INTERVAL[timeframe]}&${period}&includePrePost=false`, INTERVAL[timeframe]);
  const candles = auditYahooCandles(json, ticker).bars.map(b => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c }));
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
    if (Date.now() - Date.parse(row.fetched_at) >= marketHistoryTtl()) continue;
    const parsed = candleSchema.safeParse(row.candles);
    if (parsed.success) found.set(row.cache_key, parsed.data);
  }
  const missing = list.filter((t) => !found.has(key(t)));
  const fresh: { cache_key: string; candles: Candle[]; fetched_at: string }[] = [];
  const errors = new Map<string, string>();
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(3, missing.length) }, async () => {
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

/** This person's scan while it is still running: the minimum match it was started with, else null. */
export async function ownRunningScan(scanId: string, userId: string): Promise<{ threshold: number } | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("sketch_scans").select("threshold").eq("id", scanId).eq("user_id", userId).eq("status", "running").maybeSingle();
  return data ?? null;
}
/** The server's own record of one searched group and the matches it found; marks and totals are read from it. */
export async function recordBatch(scanId: string, userId: string, timeframe: Timeframe, offset: number, found: { ticker: string; score: number; price: number }[]): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (found.length) {
    const rows = found.map((m) => ({ scan_id: scanId, user_id: userId, ticker: m.ticker, timeframe, score: Math.max(0, Math.min(100, m.score)), price: m.price > 0 ? m.price : null }));
    const { error } = await supabaseAdmin.from("sketch_scan_results").upsert(rows, { onConflict: "scan_id,ticker,timeframe" });
    if (error) throw new Error("Scan results could not be recorded.");
  }
  const { error } = await supabaseAdmin.from("sketch_scan_batches").upsert({ scan_id: scanId, timeframe, batch_offset: offset }, { onConflict: "scan_id,timeframe,batch_offset" });
  if (error) throw new Error("Scan progress could not be recorded.");
}
/** Closes this person's running scan with totals counted from the server's record, never from the caller. */
export async function finishOwnScan(scanId: string, userId: string, groups: number, total: number): Promise<void> {
  if (!(await ownRunningScan(scanId, userId))) return;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [batches, matches, top] = await Promise.all([
    supabaseAdmin.from("sketch_scan_batches").select("scan_id", { count: "exact", head: true }).eq("scan_id", scanId),
    supabaseAdmin.from("sketch_scan_results").select("id", { count: "exact", head: true }).eq("scan_id", scanId),
    supabaseAdmin.from("sketch_scan_results").select("score").eq("scan_id", scanId).order("score", { ascending: false }).limit(1),
  ]);
  if (batches.error || matches.error || top.error) throw new Error("The scan result could not be recorded.");
  const done = Math.min(groups, batches.count ?? 0);
  const { error } = await supabaseAdmin.from("sketch_scans").update({
    scanned: Math.min(total, Math.round((done / groups) * total)), matches: matches.count ?? 0,
    top_score: top.data?.[0]?.score ?? null, status: done >= groups ? "done" : "stopped",
  }).eq("id", scanId).eq("user_id", userId).eq("status", "running");
  if (error) throw new Error("The scan result could not be recorded.");
}
