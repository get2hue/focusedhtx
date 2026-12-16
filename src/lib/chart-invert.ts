// The invert switch shared by the chart pages: one saved on/off per page, read by every chart on it.
// Inverted, a chart is drawn upside down on black with the candle colours swapped (as on Combined).
import { useCallback, useSyncExternalStore, type CSSProperties } from "react";
import type { ChartBgId } from "@/lib/chart-bg";

/** The background every inverted chart takes: true black. */
export const INVERT_BG: ChartBgId = "slate";
/** Solid, saturated candle colours for black: a rising candle is red, a falling one green. */
export const INVERT_CANDLE = { up: "stroke-[#f6465d] fill-[#f6465d]", down: "stroke-[#0ecb81] fill-[#0ecb81]" } as const;

/** Inverted on black, the moving averages keep their hues but go bright (set as CSS variables on the chart).
 * Candles are solid red and green; their border and wick come from `invertEdge`. */
export const INVERT_LINES = { "--ema-13": "oklch(0.9 0.17 85)", "--ema-48": "oklch(0.84 0.19 316)", "--ema-200": "oklch(0.82 0.18 35)", "--ema-8": "oklch(0.78 0.16 250)", "--ema-21": "oklch(0.84 0.19 305)", "--vwap": "oklch(0.86 0.19 350)" } as CSSProperties;

/** The inverted candle's one-pixel border and wick: a lighter shade of its own red or green (the user's choice).
 * Spread on the candle's group; the chart's edge rects read `--candle-edge`. */
export const invertEdge = (up: boolean) => ({ "--candle-edge": up ? "#ff9aa6" : "#7ff0c0" }) as CSSProperties;

const subs = new Map<string, Set<() => void>>();
const cache = new Map<string, boolean>();
const readOn = (key: string): boolean => {
  if (!cache.has(key)) {
    let on = false;
    try { on = localStorage.getItem(key) === "true"; } catch { /* private mode: off */ }
    cache.set(key, on);
  }
  return cache.get(key) === true;
};
/** Flips a value on screen: used wherever a drawing assumed "higher price = nearer the top". */
export const invertY = (on: boolean, lo: number, hi: number, p: number): number => (on ? p - lo : hi - p) / (hi - lo || 1);

/** `[on, flip]` for one page's key (for example `potter.invert`); every chart using the key changes together. */
export function useChartInvert(key: string): [boolean, () => void] {
  const subscribe = useCallback((fn: () => void) => {
    const set = subs.get(key) ?? new Set<() => void>();
    subs.set(key, set); set.add(fn);
    return () => { set.delete(fn); };
  }, [key]);
  const on = useSyncExternalStore(subscribe, () => readOn(key), () => false);
  const flip = useCallback(() => {
    const next = !readOn(key);
    cache.set(key, next);
    try { localStorage.setItem(key, String(next)); } catch { /* not saved */ }
    subs.get(key)?.forEach((fn) => fn());
  }, [key]);
  return [on, flip];
}
