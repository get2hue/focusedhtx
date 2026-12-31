import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { findPattern, historyStats, windowOf, type Timeframe, type Window } from "./patterns";
import { tickers } from "./universe";

/** How many tickers one scan request covers. */
export const SCAN_BATCH = 26;
export const pointsSchema = z.array(z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })).min(2).max(400);
const scanSchema = z.object({
  points: pointsSchema,
  timeframe: z.enum(["4H", "Daily", "Weekly", "Monthly"]),
  threshold: z.number().min(0).max(100),
  offset: z.number().int().min(0).max(tickers.length - 1),
  /** The run this group belongs to; the server records what it finds under it. */
  scanId: z.string().uuid().optional(),
});
/** Groups in one full search: every timeframe over the whole list. */
const TIMEFRAME_COUNT = 4;
const GROUPS = TIMEFRAME_COUNT * Math.ceil(tickers.length / SCAN_BATCH);
const detailSchema = scanSchema.omit({ threshold: true, offset: true, scanId: true }).extend({ ticker: z.string().refine((t) => tickers.includes(t)) });

/** A chart with fewer candles than this is not searched. */
const MIN_CANDLES = 30;
const NO_ACCESS = "Forbidden: this account has no access yet";

/** Compares the drawn shape with the latest candles of one group of the 311 tickers. */
export const scanBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => scanSchema.parse(d))
  .handler(async ({ data, context }) => {
    // The page guard protects only the page: each call checks that this account has been given access.
    const access = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).limit(1);
    if (access.error || !access.data || access.data.length === 0) throw new Error(NO_ACCESS);
    const { fetchSeriesMany, ownRunningScan, recordBatch } = await import("./scanner.server");
    // A recorded run searches with the minimum match it was started with, so its record cannot be skewed by the caller.
    const run = data.scanId && data.offset % SCAN_BATCH === 0 ? await ownRunningScan(data.scanId, context.userId).catch(() => null) : null;
    const threshold = run ? run.threshold : data.threshold;
    const batch = tickers.slice(data.offset, data.offset + SCAN_BATCH);
    const matches: (Window & { ticker: string; timeframe: Timeframe; score: number; price: number; asOf: number; stats: { count: number; averages: (number | null)[] } })[] = [];
    const failures: { ticker: string; reason: string }[] = [];
    let insufficient = 0;
    for (const r of await fetchSeriesMany(batch, data.timeframe)) {
      if ("error" in r) { failures.push({ ticker: r.ticker, reason: r.error }); continue; }
      if (r.candles.length < MIN_CANDLES) { insufficient++; continue; }
      const fit = findPattern(data.points, r.candles);
      if (!fit || fit.score < threshold) continue;
      const last = r.candles.at(-1)!, past = historyStats(r.candles, data.points, fit.start);
      matches.push({ ticker: r.ticker, timeframe: data.timeframe, score: fit.score, price: last.close, asOf: last.time, stats: { count: past.count, averages: past.averages }, ...windowOf(r.candles, fit) });
    }
    // A recording problem never stops or fails the search itself.
    if (run && data.scanId) await recordBatch(data.scanId, context.userId, data.timeframe, data.offset, matches).catch(() => undefined);
    return { matches: matches.sort((a, b) => b.score - a.score), failures, insufficient, scanned: batch.length };
  });

/** Closes a run: the server counts its totals and whether it finished from its own record. */
export const finishScan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ scanId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const access = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).limit(1);
    if (access.error || !access.data || access.data.length === 0) throw new Error(NO_ACCESS);
    const { finishOwnScan } = await import("./scanner.server");
    await finishOwnScan(data.scanId, context.userId, GROUPS, tickers.length);
    return { ok: true };
  });

/** One ticker's history with the closest past occurrences of the shape and what followed them. */
export const getSeries = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => detailSchema.parse(d))
  .handler(async ({ data, context }) => {
    // The page guard protects only the page: each call checks that this account has been given access.
    const access = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).limit(1);
    if (access.error || !access.data || access.data.length === 0) throw new Error(NO_ACCESS);
    const { fetchSeriesMany } = await import("./scanner.server");
    const [r] = await fetchSeriesMany([data.ticker], data.timeframe);
    if (!r || "error" in r) throw new Error(r?.error ?? "History could not be loaded.");
    const candles = r.candles, fit = findPattern(data.points, candles), stats = historyStats(candles, data.points, fit ? fit.start : candles.length - 1);
    return { candles: candles.slice(-300), occurrences: stats.occurrences.map((o) => ({ start: o.start, score: o.score, returns: o.returns, date: candles[o.end]!.time, ...windowOf(candles, o.fit, 20) })) };
  });
