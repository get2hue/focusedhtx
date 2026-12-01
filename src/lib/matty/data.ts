// Price feeds for the Matty page: exchange daily bars (weekly is built from them), plus the hourly and
// 5-minute feeds the Potter page already downloads. Kept ten minutes so repeat scans stay light on Yahoo.
import { loadFiveMinute, loadHourly, parseChart } from "@/lib/potter/data";
import type { Bar } from "@/lib/potter/engine";

const KEEP_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; bars: Bar[] }>();

export async function loadDaily(symbol: string): Promise<Bar[]> {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.bars;
  const resp = await fetch(`/api/public/yahoo?symbol=${encodeURIComponent(symbol)}&range=matty-d&custom=1`);
  if (!resp.ok) throw new Error(`Prices for ${symbol} could not be loaded`);
  const bars = parseChart(await resp.json());
  cache.set(symbol, { at: Date.now(), bars });
  return bars;
}
export { loadFiveMinute, loadHourly };
