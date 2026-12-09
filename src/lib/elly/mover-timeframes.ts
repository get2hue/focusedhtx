// The Session movers' 1hr and 4hr mini charts: real hourly bars from the exchange's regular sessions,
// reaching back days and weeks, so each line shows where today's move sits in the bigger picture.
import { et, type EBar } from "./engine";
import { parseBars } from "./data";

/** How far back each chart reaches: about two weeks of hourly closes, and the whole month of 4-hour closes. */
export const MOVER_HISTORY = { hourBars: 70, batch: 6, keepMs: 10 * 60 * 1000 } as const;
export type MoverHistory = { h1: number[]; h4: number[] };

/** Hourly closes (the newest `hourBars`) and 4-hour closes (two per session: the first four hours, then the rest). */
export function moverHistory(bars: readonly EBar[]): MoverHistory {
  const h4 = new Map<string, number>(), dayStart = new Map<string, number>();
  for (const b of bars) {
    const day = et(b.t).day;
    const start = dayStart.get(day) ?? b.t;
    dayStart.set(day, start);
    h4.set(`${day}:${Math.floor((b.t - start) / (4 * 3600))}`, b.c);
  }
  return { h1: bars.slice(-MOVER_HISTORY.hourBars).map((b) => b.c), h4: [...h4.values()] };
}

/** The same line ending at the newest price, so the chart's last point follows the live quote. */
export function withLive(line: readonly number[], price: number): number[] {
  return line.length && Number.isFinite(price) ? [...line.slice(0, -1), price] : [...line];
}

const cache = new Map<string, { at: number; data: MoverHistory | null }>();
export function knownMoverHistory(symbol: string): MoverHistory | null { return cache.get(symbol)?.data ?? null; }

/** Loads the hourly history still missing or old, a few stocks per request; a failed batch is retried on the next call. */
export async function loadMoverHistory(symbols: readonly string[]): Promise<void> {
  const now = Date.now();
  const need = [...new Set(symbols)].filter((s) => { const hit = cache.get(s); return !hit || now - hit.at > MOVER_HISTORY.keepMs; });
  const batches: string[][] = [];
  for (let i = 0; i < need.length; i += MOVER_HISTORY.batch) batches.push(need.slice(i, i + MOVER_HISTORY.batch));
  await Promise.all(batches.map(async (batch) => {
    try {
      const resp = await fetch(`/api/public/yahoo?symbols=${encodeURIComponent(batch.join(","))}&ranges=elly-h`);
      if (!resp.ok) return;
      const json = (await resp.json()) as { feeds?: Record<string, Record<string, unknown>> };
      for (const sym of batch) {
        try { cache.set(sym, { at: Date.now(), data: moverHistory(parseBars(json.feeds?.[sym]?.["elly-h"])) }); } catch { /* no bars for this stock: asked again next time */ }
      }
    } catch { /* the next page turn or refresh asks again */ }
  }));
}
