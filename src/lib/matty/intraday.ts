import type { ScanResult } from "./engine";

/** The 5-minute feed is only worth downloading when a gap is open or price is close to a major level. */
export function needsFiveMinute(r: ScanResult, dayAtr: number): boolean {
  if (r.signals.some((s) => s.setup === "Gap Fill")) return true;
  const p = r.plan.price;
  return r.levels.some((l) => l.major && l.tf !== "1H" && Math.min(Math.abs(p - l.low), Math.abs(p - l.high)) <= 1.5 * dayAtr);
}
