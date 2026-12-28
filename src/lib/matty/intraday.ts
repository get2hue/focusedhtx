import { MATTY_CONFIG, type MattyConfig } from "./config";
import { blindLevels, type ScanResult } from "./engine";

/** Price distance from the newest price to the nearest level a sweep can be read against (0 inside one, Infinity with none). */
export function levelGap(r: ScanResult): number {
  const p = r.plan.price;
  return blindLevels(r.levels).reduce((best, l) => Math.min(best, p > l.high ? p - l.high : p < l.low ? l.low - p : 0), Infinity);
}
/** The 5-minute feed is only worth downloading when a gap is open or price is within the download radius (`blindFetchAtr`) of such a level. The scan, the minute refresh and Review all decide with this. */
export function needsFiveMinute(r: ScanResult, dayAtr: number = r.plan.dayAtr, cfg: MattyConfig = MATTY_CONFIG): boolean {
  return r.signals.some((s) => s.setup === "Gap Fill") || levelGap(r) <= cfg.blindFetchAtr * dayAtr;
}
/** Inside the Blind Man watch radius (`blindWatchAtr`, the engine's own): worth a fresh price every minute. */
export const onBlindWatch = (r: ScanResult, cfg: MattyConfig = MATTY_CONFIG): boolean => levelGap(r) <= cfg.blindWatchAtr * r.plan.dayAtr;
