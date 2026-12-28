import { regularHours, type Tick } from "../live-ticks";
import type { TfBar } from "./engine";

/** A newest price further than this from the last candle's close is a stray print, not drawn. */
const TICK_JUMP = 0.02;

/**
 * The candles a Potter card draws: the scan's closed candles, the candle still forming at the scan, and the
 * newest price folded into it (or opening the next candle once that one's time is up). Display only: boxes,
 * signals and prices on the card still come from closed candles. Real prices only; the next scan replaces it.
 */
export function liveBars(closed: readonly TfBar[], forming: TfBar | undefined, tick: Tick | undefined): readonly TfBar[] {
  const lastClosed = closed.at(-1);
  const base = forming && (!lastClosed || forming.t > lastClosed.t) ? [...closed, forming] : closed;
  const last = base.at(-1);
  if (!tick || !last || !(last.c > 0) || tick.t <= last.t || !regularHours(tick.t) || Math.abs(tick.p - last.c) / last.c > TICK_JUMP) return base;
  const { p } = tick;
  if (tick.t < last.end) return [...base.slice(0, -1), { ...last, h: Math.max(last.h, p), l: Math.min(last.l, p), c: p }];
  return [...base, { t: Math.max(last.end, last.t + 1), end: Math.max(last.end, tick.t) + (last.end - last.t), o: p, h: p, l: p, c: p }];
}

/** The price a card reads its entry state from: the newest regular-hours price when it is a sane step from the scan's, else the scan's own. */
export function livePrice(scanPrice: number, tick: Tick | undefined): number {
  if (!tick || !(tick.p > 0) || !regularHours(tick.t)) return scanPrice;
  return Number.isFinite(scanPrice) && scanPrice > 0 && Math.abs(tick.p - scanPrice) / scanPrice > TICK_JUMP * 2 ? scanPrice : tick.p;
}
