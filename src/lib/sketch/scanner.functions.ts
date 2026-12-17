import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { bestWindow, historyStats, resample, type Candle } from "./patterns";
import { tickers } from "./universe";

/** How many tickers one scan request covers. */
export const SCAN_BATCH = 26;
export const pointsSchema = z.array(z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })).min(2).max(400);
const scanSchema = z.object({
  points: pointsSchema,
  timeframe: z.enum(["4H", "Daily", "Weekly", "Monthly"]),
  windowLen: z.union([z.literal(24), z.literal(40), z.literal(64)]),
  threshold: z.number().min(0).max(100),
  offset: z.number().int().min(0).max(tickers.length - 1),
});
const detailSchema = scanSchema.omit({ threshold: true, offset: true }).extend({ ticker: z.string().refine((t) => tickers.includes(t)) });

const NO_ACCESS = "Forbidden: this account has no access yet";

/** Compares the drawn shape with the latest candles of one group of the 311 tickers. */
export const scanBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => scanSchema.parse(d))
  .handler(async ({ data, context }) => {
    // The page guard protects only the page: each call checks that this account has been given access.
    const access = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).limit(1);
    if (access.error || !access.data || access.data.length === 0) throw new Error(NO_ACCESS);
    const { fetchSeriesMany } = await import("./scanner.server");
    const target = resample(data.points, data.windowLen), batch = tickers.slice(data.offset, data.offset + SCAN_BATCH);
    const matches: { ticker: string; score: number; price: number; candles: Candle[]; asOf: number; stats: ReturnType<typeof historyStats> }[] = [];
    const failures: { ticker: string; reason: string }[] = [];
    let insufficient = 0;
    for (const r of await fetchSeriesMany(batch, data.timeframe)) {
      if ("error" in r) { failures.push({ ticker: r.ticker, reason: r.error }); continue; }
      if (r.candles.length < data.windowLen) { insufficient++; continue; }
      const best = bestWindow(data.points, r.candles, data.windowLen);
      if (!best) { insufficient++; continue; }
      const { score, candles: recent } = best;
      if (score >= data.threshold) matches.push({ ticker: r.ticker, score, price: recent.at(-1)!.close, candles: recent, asOf: r.candles.at(-1)!.time, stats: historyStats(r.candles, target, data.windowLen) });
    }
    return { matches: matches.sort((a, b) => b.score - a.score), failures, insufficient, scanned: batch.length };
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
    const candles = r.candles, stats = historyStats(candles, resample(data.points, data.windowLen), data.windowLen);
    return { candles: candles.slice(-300), occurrences: stats.occurrences.map((o) => ({ ...o, date: candles[o.end]!.time, candles: candles.slice(o.start, o.end + 21) })) };
  });
