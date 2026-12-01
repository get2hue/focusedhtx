// Price feed for the Potter page. Extended hours are always requested: the strategy does not work
// on regular-hours-only data. Downloads are kept for ten minutes so repeat scans are fast and the
// price source is not hammered.
import { cleanBars, type Bar } from "./engine";

const KEEP_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; bars: Bar[] }>();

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

async function load(symbol: string, range: "potter-h" | "potter-m" | "potter-mo"): Promise<Bar[]> {
  const key = `${symbol}:${range}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.bars;
  const resp = await fetch(`/api/public/yahoo?symbol=${encodeURIComponent(symbol)}&range=${range}&custom=1`);
  if (!resp.ok) throw new Error(`Prices for ${symbol} could not be loaded`);
  const bars = cleanBars(parseChart(await resp.json()));
  cache.set(key, { at: Date.now(), bars });
  return bars;
}

export const loadHourly = (symbol: string) => load(symbol, "potter-h");
export const loadFiveMinute = (symbol: string) => load(symbol, "potter-m");
/** Twenty years of the exchange's monthly bars, for the Monthly timeframe. */
export const loadMonthly = (symbol: string) => load(symbol, "potter-mo");
