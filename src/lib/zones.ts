// Daily zones for the Focused chart (the user's rule sheet, Dec 15 2026). Display only: no entry,
// target or alert reads them. A mirror of this file runs inside the dashboard file (DAILY_ZONES block);
// `src/test/daily-zones.test.ts` runs both on the same candles.
export type ZBar = { t: number; o: number; h: number; l: number; c: number; day: string };
/** `kind` is what the zone formed as and never changes (the box does not move); `role` flips when it breaks. */
export type Zone = { kind: "R" | "S"; map: boolean; top: number; bottom: number; t: number; role: "R" | "S"; broken: boolean; wasBroken: boolean };
export const ZONE_RULES = {
  /** A body edge at or beyond the wick leaves a zone this tall (% of price) inside the wick. */
  minHeightPct: 0.05,
  /** Zones read 15-minute candles. */
  candleSec: 900,
} as const;

/** The wick of candle `i` to that candle's own body: its high down to the body top, or its low up to the body bottom. */
function zoneAt(bars: readonly ZBar[], i: number, kind: "R" | "S", map: boolean): Zone {
  const b = bars[i]!, min = ZONE_RULES.minHeightPct / 100;
  if (kind === "R") {
    const edge = Math.max(b.o, b.c);
    return { kind, map, top: b.h, bottom: edge >= b.h ? b.h * (1 - min) : edge, t: b.t, role: "R", broken: false, wasBroken: false };
  }
  const edge = Math.min(b.o, b.c);
  return { kind, map, top: edge <= b.l ? b.l * (1 + min) : edge, bottom: b.l, t: b.t, role: "S", broken: false, wasBroken: false };
}
/** One confirmed 15-minute close: beyond the far edge breaks and flips the zone, back inside makes it live again. */
function stepZone(z: Zone, close: number) {
  const beyond = z.role === "R" ? close > z.top : close < z.bottom;
  if (!z.broken) {
    if (beyond) { z.broken = true; z.wasBroken = true; z.role = z.role === "R" ? "S" : "R"; }
  } else if (close >= z.bottom && close <= z.top) z.broken = false;
  else if (beyond) z.role = z.role === "R" ? "S" : "R";
}

/**
 * The zones to draw for the session `today`. `bars` are confirmed regular-session 15-minute candles,
 * oldest first, of every session in hand (today's included). Every finished session leaves two zones:
 * its highest-wick candle (wick down to that candle's body) and its lowest-wick candle (wick up to the
 * body). Yesterday's two come first during the session; an older one is drawn only while untouched,
 * meaning no candle had closed over it before today's open. Today's crossed zones retire at the close.
 * `official` is the exchange's own high and low for yesterday: when given, they are yesterday's wick
 * edges (candle feeds can be a few cents off).
 */
export function dailyZones(bars: readonly ZBar[], today: string, official: { high?: number | null; low?: number | null } = {}, sessionFinished = false): Zone[] {
  const start = bars.findIndex((b) => b.day >= today), ti = start < 0 ? bars.length : start;
  if (ti === 0) return [];
  const yDay = bars[ti - 1]!.day, map: Zone[] = [], older: Zone[] = [];
  for (let end = ti; end > 0;) {
    const day = bars[end - 1]!.day;
    let from = end - 1, hi = from, lo = from;
    for (; from >= 0 && bars[from]!.day === day; from--) {
      if (bars[from]!.h >= bars[hi]!.h) hi = from;
      if (bars[from]!.l <= bars[lo]!.l) lo = from;
    }
    const isMap = day === yDay, r = zoneAt(bars, hi, "R", isMap), s = zoneAt(bars, lo, "S", isMap);
    if (isMap) {
      if (typeof official.high === "number" && Number.isFinite(official.high) && official.high > r.bottom) r.top = official.high;
      if (typeof official.low === "number" && Number.isFinite(official.low) && official.low < s.top) s.bottom = official.low;
    }
    for (const z of [r, s]) {
      // Keep today's broken display until the close; then retire every crossed zone permanently.
      let untouched = true;
      for (let k = end; k < bars.length; k++) {
        if (k === ti && z.wasBroken) untouched = false;
        stepZone(z, bars[k]!.c);
      }
      if (ti === bars.length && z.wasBroken) untouched = false;
      if (sessionFinished && z.wasBroken) continue;
      if (isMap) map.push(z);
      else if (untouched) older.push(z);
    }
    end = from + 1;
  }
  return [...map, ...older];
}

/** Older sessions from the 15-minute history in front of the live feed's own candles. */
export function withZoneHistory(history: readonly ZBar[], live: readonly ZBar[]): ZBar[] {
  const first = live[0]?.day;
  return first ? [...history.filter((b) => b.day < first), ...live] : [...history];
}
