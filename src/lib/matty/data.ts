// Price feeds for the Matty page: exchange daily bars (weekly is built from them), plus the hourly and
// 5-minute feeds the Potter page already downloads. Kept ten minutes so repeat scans stay light on Yahoo.
import { BATCH, loadFiveMinute, loadHourly, parseChart, preload, takePreloaded } from "@/lib/potter/data";
import type { Bar } from "@/lib/potter/engine";

const KEEP_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; bars: Bar[] }>();

export async function loadDaily(symbol: string): Promise<Bar[]> {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.bars;
  let json = takePreloaded(symbol, "matty-d");
  if (json === undefined) {
    const resp = await fetch(`/api/public/yahoo?symbol=${encodeURIComponent(symbol)}&range=matty-d&custom=1`, { signal: AbortSignal.timeout(15_000) });
    if (!resp.ok) throw new Error(`Prices for ${symbol} could not be loaded`);
    json = await resp.json();
  }
  const bars = parseChart(json);
  cache.set(symbol, { at: Date.now(), bars });
  return bars;
}
/** The daily and hourly feeds for several stocks in one request, ahead of a scan. */
export const preloadScan = (symbols: readonly string[]) => preload(symbols, ["matty-d", "potter-h"], (sym, r) => r === "matty-d" && Boolean(cache.get(sym) && Date.now() - cache.get(sym)!.at < KEEP_MS));
/** The 5-minute feed for the stocks of a batch that need it, in one request instead of one per stock. */
export const preloadFiveMinute = (symbols: readonly string[]) => preload(symbols, ["potter-m"]);
export { BATCH, loadFiveMinute, loadHourly };
