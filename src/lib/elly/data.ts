// Price feeds for the EllyD page. The 5-minute and 1-minute feeds are live (never kept); the daily
// bars change once a day, so they are kept ten minutes.
import type { EBar } from "./engine";

type Chart = { chart?: { result?: { timestamp?: number[]; indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[]; volume?: (number | null)[] }[] } }[] } };

export function parseBars(json: unknown): EBar[] {
  const res = (json as Chart)?.chart?.result?.[0];
  const q = res?.indicators?.quote?.[0];
  const ts = res?.timestamp;
  if (!ts || !q) throw new Error("No price bars");
  const out: EBar[] = [];
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i], v = q.volume?.[i];
    if (typeof t === "number" && typeof o === "number" && typeof h === "number" && typeof l === "number" && typeof c === "number") out.push({ t, o, h, l, c, ...(typeof v === "number" ? { v } : {}) });
  }
  if (!out.length) throw new Error("No price bars");
  return out;
}

async function load(symbol: string, range: "elly-m" | "elly-d" | "elly-1"): Promise<EBar[]> {
  const resp = await fetch(`/api/public/yahoo?symbol=${encodeURIComponent(symbol)}&range=${range}&custom=1`);
  if (!resp.ok) throw new Error(`Prices for ${symbol} could not be loaded`);
  return parseBars(await resp.json());
}

const KEEP_MS = 10 * 60 * 1000;
const dailyCache = new Map<string, { at: number; bars: EBar[] }>();
export async function loadDaily(symbol: string): Promise<EBar[]> {
  const hit = dailyCache.get(symbol);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.bars;
  const bars = await load(symbol, "elly-d");
  dailyCache.set(symbol, { at: Date.now(), bars });
  return bars;
}
export const loadFiveMinute = (symbol: string) => load(symbol, "elly-m");
export const loadOneMinute = (symbol: string) => load(symbol, "elly-1");
