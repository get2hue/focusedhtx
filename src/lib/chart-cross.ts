// The shared pointer of the Combined page: where the mouse is on one chart (a time and a price),
// so the other charts of that ticker can mark the same spot on their own candle size.
export type Cross = { /** Seconds; null when the mouse is past the chart's candles. */ t: number | null; p: number; /** The chart the mouse is on. */ from: string };
export type CrossStore = { get: () => Cross | null; set: (c: Cross | null) => void; subscribe: (fn: () => void) => () => void };

/** A tiny store: moving the mouse redraws only the pointer lines, never the candles. */
export function crossStore(): CrossStore {
  let now: Cross | null = null;
  const subs = new Set<() => void>();
  return {
    get: () => now,
    set: (c) => { if (c === now || (c && now && c.t === now.t && c.p === now.p && c.from === now.from)) return; now = c; subs.forEach((fn) => fn()); },
    subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}

type Timed = { t: number };
/** The time under a chart position. Candle `i` covers slots `i - 0.5` to `i + 0.5` and `tfSec` seconds from its start. */
export function timeAtSlot(bars: readonly Timed[], slot: number, tfSec: number): number | null {
  const i = Math.round(slot), b = bars[i];
  return b ? b.t + (slot - i + 0.5) * tfSec : null;
}
/** The chart position of a time, inside the candle that holds it; null before the first candle or after the newest one. */
export function slotAtTime(bars: readonly Timed[], t: number, tfSec: number): number | null {
  const first = bars[0], last = bars[bars.length - 1];
  if (!first || !last || !(tfSec > 0) || t < first.t || t > last.t + tfSec) return null;
  let lo = 0, hi = bars.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid]!.t <= t) lo = mid; else hi = mid - 1; }
  // A time in a gap between candles (overnight, a halt) sits at the end of the candle before it.
  return lo - 0.5 + Math.min(1, (t - bars[lo]!.t) / tfSec);
}

/** What the user draws on a Combined chart: kept as times and prices, so each of the ticker's charts shows it on its own candle size. */
export type Drawing = { id: string; color: string } & ({ kind: "ray"; /** Where the ray starts; it runs right from there. */ t: number; p: number } | { kind: "rect"; t1: number; t2: number; p1: number; p2: number });
export type DrawTool = "ray" | "rect";
export const DRAW_COLORS = ["#2962ff", "#e53935", "#00a86b", "#ff9800", "#9c27b0", "#f5c518"] as const;
export const MAX_DRAWINGS = 40;
export function isDrawing(v: unknown): v is Drawing {
  const d = v as Record<string, unknown> | null, num = (k: string) => typeof d?.[k] === "number" && Number.isFinite(d[k]);
  if (!d || typeof d["id"] !== "string" || typeof d["color"] !== "string" || !/^#[0-9a-f]{6}$/i.test(d["color"])) return false;
  return d["kind"] === "ray" ? num("t") && num("p") : d["kind"] === "rect" && num("t1") && num("t2") && num("p1") && num("p2");
}
