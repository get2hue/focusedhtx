// Sixty days of regular-session 15-minute candles for the daily zones (`zones.ts`). Past sessions do
// not change, so a download is kept for six hours.
import { parseBars } from "./elly/data";
import { et } from "./elly/engine";
import { ZONE_RULES, type ZBar } from "./zones";

const KEEP_MS = 6 * 60 * 60 * 1000, RETRY_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; bars: ZBar[] }>();

/** Regular-session candles (the last one carrying the first after-hours candle), and only when they really are 15 minutes apart. */
export function zoneBars(bars: readonly { t: number; o: number; h: number; l: number; c: number }[]): ZBar[] {
  const out: ZBar[] = [];
  let steps = 0, quarter = 0;
  for (const b of bars) {
    const e = et(b.t);
    const prev = out[out.length - 1];
    // Extended hours on: the candle after the session's last one is the first after-hours candle.
    if (e.min >= 960) { if (prev && prev.day === e.day && !prev.next) prev.next = { o: b.o, c: b.c }; continue; }
    if (e.min < 570) continue;
    if (prev && prev.day === e.day) { steps++; if (b.t - prev.t === ZONE_RULES.candleSec) quarter++; }
    out.push({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, day: e.day });
  }
  return steps > 0 && quarter / steps > 0.9 ? out : [];
}

/** Never throws: without history the chart still draws the zones its live feed can find. */
export async function loadZoneHistory(symbol: string): Promise<ZBar[]> {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < (hit.bars.length ? KEEP_MS : RETRY_MS)) return hit.bars;
  let bars: ZBar[] = [];
  try {
    const resp = await fetch(`/api/public/yahoo?symbol=${encodeURIComponent(symbol)}&range=zones-15&custom=1`, { signal: AbortSignal.timeout(15_000) });
    if (resp.ok) bars = zoneBars(parseBars(await resp.json()));
  } catch { /* the live feed's sessions stand in */ }
  cache.set(symbol, { at: Date.now(), bars });
  return bars;
}
