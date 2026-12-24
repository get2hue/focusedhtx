import { useEffect, useRef } from "react";

/** The newest traded price of a ticker, its trade time (unix seconds) and when the page got it (ms). */
export type Tick = { p: number; t: number; got: number };
type OHLC = { t: number; o: number; h: number; l: number; c: number };

/** Charts fold the newest price into their forming candle this often between full pulls. */
export const TICK_MS = 2000;
const TICK_MAX = 20, TICK_JUMP = 0.02;

const clock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function ny(sec: number): { day: string; min: number; dow: string } {
  const p: Record<string, string> = {};
  for (const part of clock.formatToParts(new Date(sec * 1000))) p[part.type] = part.value;
  return { day: `${p["year"]}-${p["month"]}-${p["day"]}`, min: Number(p["hour"]) * 60 + Number(p["minute"]), dow: p["weekday"] ?? "" };
}
/** Regular trading hours, 09:30 to 16:00 New York time on a weekday. */
export function regularHours(sec: number): boolean {
  const n = ny(sec);
  return n.dow !== "Sat" && n.dow !== "Sun" && n.min >= 570 && n.min < 960;
}

/**
 * The candles with a tick folded into the one still forming (the given list is left as it is). `fetchedAt` is when
 * the candles were downloaded: only a tick the page got after that is newer than them. Ignored: a tick outside
 * regular hours, from another day than the last candle, or more than TICK_JUMP from the last close (a stray print).
 * Real prices only; the next full pull replaces the candle with the feed's own.
 */
export function foldTick<B extends OHLC>(bars: readonly B[], tick: Tick | undefined, stepSec: number, fetchedAt: number): readonly B[] {
  const last = bars.at(-1);
  if (!tick || !last || tick.got <= fetchedAt || tick.t <= last.t || !(last.c > 0) || Math.abs(tick.p - last.c) / last.c > TICK_JUMP) return bars;
  if (!regularHours(tick.t) || ny(tick.t).day !== ny(last.t).day) return bars;
  if (tick.t - last.t < stepSec) {
    if (tick.p === last.c) return bars;
    return [...bars.slice(0, -1), { ...last, h: Math.max(last.h, tick.p), l: Math.min(last.l, tick.p), c: tick.p }];
  }
  const { p } = tick;
  return [...bars, { ...last, t: Math.floor(tick.t / stepSec) * stepSec, o: p, h: p, l: p, c: p, ...("v" in last ? { v: 0 } : {}) }];
}

/** One small download with the newest price of every listed ticker (at most 20 per request). */
export async function loadTicks(symbols: readonly string[]): Promise<Map<string, Tick>> {
  const out = new Map<string, Tick>();
  const batches: string[][] = [];
  for (let i = 0; i < symbols.length; i += TICK_MAX) batches.push(symbols.slice(i, i + TICK_MAX));
  await Promise.all(batches.map(async (batch) => {
    try {
      const resp = await fetch(`/api/public/yahoo?ticks=${batch.map(encodeURIComponent).join(",")}`, { cache: "no-store", signal: AbortSignal.timeout(4500) });
      if (!resp.ok) return;
      const json = (await resp.json()) as { ticks?: Record<string, { p?: unknown; t?: unknown }> };
      const got = Date.now();
      for (const [sym, k] of Object.entries(json.ticks ?? {})) if (typeof k.p === "number" && typeof k.t === "number") out.set(sym, { p: k.p, t: k.t, got });
    } catch { /* the next tick tries again; full pulls carry on */ }
  }));
  return out;
}

/** Calls `onTicks` with the newest prices of `symbols` every TICK_MS while the market trades and the page is in view. */
export function useLiveTicks(symbols: readonly string[], onTicks: (ticks: Map<string, Tick>) => void): void {
  const key = symbols.join(","), handler = useRef(onTicks);
  handler.current = onTicks;
  useEffect(() => {
    if (!key) return;
    let off = false, busy = false;
    const timer = window.setInterval(() => {
      if (busy || document.visibilityState !== "visible" || !regularHours(Date.now() / 1000)) return;
      busy = true;
      void loadTicks(key.split(",")).then((ticks) => { busy = false; if (!off && ticks.size) handler.current(ticks); });
    }, TICK_MS);
    return () => { off = true; window.clearInterval(timer); };
  }, [key]);
}
