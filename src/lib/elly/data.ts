// Price feeds for the EllyD page. The 5-minute and 1-minute feeds are live (never kept); the daily
// bars change once a day, so they are kept ten minutes.
import { et, type EBar } from "./engine";
import { marketHistoryTtl } from "../market-data-check";
import { onPriceHeal } from "../data-heartbeat";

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
onPriceHeal(({ symbol, range }) => { if (range === "elly-d") dailyCache.delete(symbol); });
export async function loadDaily(symbol: string): Promise<EBar[]> {
  const hit = dailyCache.get(symbol);
  if (hit && Date.now() - hit.at < marketHistoryTtl()) return hit.bars;
  const bars = await load(symbol, "elly-d");
  dailyCache.set(symbol, { at: Date.now(), bars });
  return bars;
}
/** Yesterday's exact high and low from the exchange's daily bar; it cannot change during the day, so it is asked for once. */
const rangeCache = new Map<string, { day: string; pdh: number; pdl: number }>();
const RANGE_KEY = "elly.dayRanges";
let rangesRead = "";
/** The day's checked ranges are kept in the browser, so a reload does not ask the exchange for every stock again. */
function readRanges(today: string) {
  if (rangesRead === today) return;
  rangesRead = today;
  try {
    const saved = JSON.parse(window.localStorage.getItem(RANGE_KEY) ?? "null") as { day?: string; ranges?: Record<string, [number, number]> } | null;
    if (saved?.day !== today || !saved.ranges) return;
    for (const [sym, r] of Object.entries(saved.ranges)) if (Number.isFinite(r?.[0]) && Number.isFinite(r?.[1])) rangeCache.set(sym, { day: today, pdh: r[0], pdl: r[1] });
  } catch { /* storage is optional */ }
}
export function saveDayRanges(today: string) {
  try {
    const ranges: Record<string, [number, number]> = {};
    for (const [sym, r] of rangeCache) if (r.day === today) ranges[sym] = [r.pdh, r.pdl];
    window.localStorage.setItem(RANGE_KEY, JSON.stringify({ day: today, ranges }));
  } catch { /* storage is optional */ }
}
/** The checked ranges already in hand for these stocks (from this visit or kept in the browser today). */
export function knownDayRanges(symbols: readonly string[], today: string): Record<string, { pdh: number; pdl: number }> {
  readRanges(today);
  const out: Record<string, { pdh: number; pdl: number }> = {};
  for (const sym of symbols) { const hit = rangeCache.get(sym); if (hit?.day === today) out[sym] = hit; }
  return out;
}
/** Asks for the ranges still missing, 20 stocks per request; a batch that fails is left for the next scan. */
const RANGE_BATCH = 20, RANGE_WORKERS = 4;
export async function loadDayRanges(symbols: readonly string[], today: string): Promise<void> {
  const known = knownDayRanges(symbols, today), missing = symbols.filter((s) => !known[s]);
  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += RANGE_BATCH) batches.push(missing.slice(i, i + RANGE_BATCH));
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++]!;
      try {
        const resp = await fetch(`/api/public/dayranges?day=${today}&symbols=${encodeURIComponent(batch.join(","))}`);
        if (!resp.ok) continue;
        const json = (await resp.json()) as { ranges?: Record<string, [number, number]> };
        for (const [sym, r] of Object.entries(json.ranges ?? {})) if (Number.isFinite(r?.[0]) && Number.isFinite(r?.[1])) rangeCache.set(sym, { day: today, pdh: r[0], pdl: r[1] });
        saveDayRanges(today);
      } catch { /* the feed's own range stands in until the next scan */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(RANGE_WORKERS, batches.length) }, worker));
}
export const loadFiveMinute = (symbol: string) => load(symbol, "elly-m");
export const loadOneMinute = (symbol: string) => load(symbol, "elly-1");

// Premarket gappers: today's 5-minute prices for up to GAP_BATCH stocks per request.
import type { GapFeed } from "./gaps";
const GAP_BATCH = 20, GAP_WORKERS = 8;
export async function loadGapFeeds(symbols: readonly string[]): Promise<GapFeed[]> {
  const batches: string[][] = [];
  for (let i = 0; i < symbols.length; i += GAP_BATCH) batches.push(symbols.slice(i, i + GAP_BATCH));
  const out: GapFeed[] = [];
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++]!;
      try {
        const resp = await fetch(`/api/public/gappers?symbols=${encodeURIComponent(batch.join(","))}`);
        if (!resp.ok) continue;
        const json = (await resp.json()) as { feeds?: GapFeed[] };
        if (Array.isArray(json.feeds)) out.push(...json.feeds);
      } catch { /* a batch that fails is skipped; the next refresh asks again */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(GAP_WORKERS, batches.length) }, worker));
  if (!out.length) throw new Error("No premarket prices came back");
  return out;
}
