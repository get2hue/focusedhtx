// Price feeds for the Matty page: exchange daily bars (weekly is built from them), plus the hourly and
// 5-minute feeds the Potter page already downloads. Kept ten minutes so repeat scans stay light on Yahoo.
import { guardNoSource } from "@/lib/no-source";
import { BATCH, loadFiveMinute, loadHourly, parseChart, preload, takePreloaded } from "@/lib/potter/data";
import type { Bar } from "@/lib/potter/engine";
import { marketHistoryTtl } from "@/lib/market-data-check";
import { onPriceHeal } from "@/lib/data-heartbeat";

const KEEP_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; bars: Bar[] }>();
onPriceHeal(({ symbol, range }) => { if (range === "matty-d") cache.delete(symbol); });

export async function loadDaily(symbol: string): Promise<Bar[]> {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < marketHistoryTtl()) return hit.bars;
  guardNoSource(symbol);
  let json = takePreloaded(symbol, "matty-d");
  if (json === undefined) {
    const resp = await fetch(`/api/public/yahoo?symbol=${encodeURIComponent(symbol)}&range=matty-d&custom=1`, { signal: AbortSignal.timeout(15_000) });
    if (resp.status === 404) guardNoSource(symbol, await resp.json().catch(() => null));
    if (!resp.ok) throw new Error(`Prices for ${symbol} could not be loaded`);
    json = await resp.json();
  }
  guardNoSource(symbol, json);
  const bars = parseChart(json);
  cache.set(symbol, { at: Date.now(), bars });
  return bars;
}
/** The daily and hourly feeds for several stocks in one request, ahead of a scan. */
export const preloadScan = (symbols: readonly string[]) => preload(symbols, ["matty-d", "potter-h"], (sym, r) => r === "matty-d" && Boolean(cache.get(sym) && Date.now() - cache.get(sym)!.at < marketHistoryTtl()));
/** The 5-minute feed for the stocks of a batch that need it, in one request instead of one per stock. */
export const preloadFiveMinute = (symbols: readonly string[]) => preload(symbols, ["potter-m"]);
export { BATCH, loadFiveMinute, loadHourly };

/** The newest regular-session or premarket price for up to a few dozen stocks (the EllyD scan feed, 20 per request, never kept): the page's one-minute heads-up refresh. */
export async function loadLivePrices(symbols: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const batches: string[][] = [];
  for (let i = 0; i < symbols.length; i += 20) batches.push(symbols.slice(i, i + 20));
  await Promise.all(batches.map(async (batch) => {
    try {
      const resp = await fetch(`/api/public/gappers?symbols=${encodeURIComponent(batch.join(","))}`, { signal: AbortSignal.timeout(12_000) });
      if (!resp.ok) return;
      const json = (await resp.json()) as { feeds?: { symbol?: string; c?: (number | null)[] }[] };
      for (const f of json.feeds ?? []) {
        const last = (f.c ?? []).filter((v): v is number => typeof v === "number").at(-1);
        if (f.symbol && last != null) out.set(f.symbol, last);
      }
    } catch { /* a batch that fails keeps its last price until the next minute */ }
  }));
  return out;
}
