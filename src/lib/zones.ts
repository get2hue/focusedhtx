// Daily zones for the Focused chart (the user's rule sheet, Dec 15 2026). Display only: no entry,
// target or alert reads them. A mirror of this file runs inside the dashboard file (DAILY_ZONES block);
// `src/test/daily-zones.test.ts` runs both on the same candles.
/** `next` is the first after-hours candle (extended hours on), carried by a session's last regular candle. */
export type ZBar = { t: number; o: number; h: number; l: number; c: number; day: string; next?: { o: number; c: number } };
/** `kind` is what the zone formed as and never changes (the box does not move); `role` flips when it breaks. */
export type Zone = { kind: "R" | "S"; map: boolean; top: number; bottom: number; t: number; role: "R" | "S"; broken: boolean; wasBroken: boolean };
export const ZONE_RULES = {
  /** A body edge at or beyond the wick leaves a zone this tall (% of price) inside the wick. */
  minHeightPct: 0.05,
  /** A rejection or bounce stands out from this many candles on each side. */
  wing: 2,
  /** Zones read 15-minute candles. */
  candleSec: 900,
} as const;

/** The wick of candle `i` to the body of the next 15-minute candle: the session's next one, the first after-hours candle after the last one (its own body only when that is missing). */
function zoneAt(bars: readonly ZBar[], i: number, kind: "R" | "S", map: boolean): Zone {
  const b = bars[i]!, after = bars[i + 1], n = after && after.day === b.day ? after : b.next ?? b, min = ZONE_RULES.minHeightPct / 100;
  if (kind === "R") {
    const edge = Math.max(n.o, n.c);
    return { kind, map, top: b.h, bottom: edge >= b.h ? b.h * (1 - min) : edge, t: b.t, role: "R", broken: false, wasBroken: false };
  }
  const edge = Math.min(n.o, n.c);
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
function stands(bars: readonly ZBar[], i: number, kind: "R" | "S"): boolean {
  for (let k = 1; k <= ZONE_RULES.wing; k++) {
    const a = bars[i - k], b = bars[i + k], me = bars[i]!;
    if (!a || !b) return false;
    if (kind === "R" ? a.h >= me.h || b.h >= me.h : a.l <= me.l || b.l <= me.l) return false;
  }
  return true;
}

/**
 * The zones to draw for the session `today`. `bars` are confirmed regular-session 15-minute candles,
 * oldest first, of every session in hand (today's included). First yesterday's two map zones (always),
 * then the two target zones: the nearest above and the nearest below the price, out of the rejections
 * above yesterday's high and bounces below yesterday's low that were never broken before today's open
 * (the newer of two that overlap); a zone that breaks today stays in play, with its role flipped.
 * `official` is the exchange's own high and low for yesterday: when given, they are the map zones'
 * wick edges and yesterday's range (candle feeds can be a few cents off).
 */
export function dailyZones(bars: readonly ZBar[], today: string, official: { high?: number | null; low?: number | null } = {}): Zone[] {
  const start = bars.findIndex((b) => b.day >= today), ti = start < 0 ? bars.length : start;
  if (ti === 0) return [];
  const yDay = bars[ti - 1]!.day;
  let hi = -1, lo = -1;
  for (let i = ti - 1; i >= 0 && bars[i]!.day === yDay; i--) {
    if (hi < 0 || bars[i]!.h >= bars[hi]!.h) hi = i;
    if (lo < 0 || bars[i]!.l <= bars[lo]!.l) lo = i;
  }
  const map: [Zone, Zone] = [zoneAt(bars, hi, "R", true), zoneAt(bars, lo, "S", true)], w = ZONE_RULES.wing;
  if (typeof official.high === "number" && Number.isFinite(official.high) && official.high > map[0].bottom) map[0].top = official.high;
  if (typeof official.low === "number" && Number.isFinite(official.low) && official.low < map[1].top) map[1].bottom = official.low;
  const yh = map[0].top, yl = map[1].bottom;
  let targets: Zone[] = [];
  for (let j = 0; j < bars.length; j++) {
    if (j === ti) targets = targets.filter((z) => !z.wasBroken);
    const close = bars[j]!.c;
    for (const z of targets) stepZone(z, close);
    if (j >= ti) for (const z of map) stepZone(z, close);
    // The candle two back is now known to stand out (or not) from the two after it.
    const i = j - w;
    if (i < w) continue;
    for (const kind of ["R", "S"] as const) {
      if (kind === "R" ? bars[i]!.h <= yh : bars[i]!.l >= yl) continue;
      if (!stands(bars, i, kind)) continue;
      const z = zoneAt(bars, i, kind, false);
      for (let k = i + 1; k <= j; k++) stepZone(z, bars[k]!.c);
      // Never two live zones stacked on one side: the newer one stays.
      targets = targets.filter((o) => o.kind !== kind || o.broken || o.top < z.bottom || o.bottom > z.top);
      targets.push(z);
    }
  }
  if (ti === bars.length) targets = targets.filter((z) => !z.wasBroken);
  // Price travels zone to zone: of the target zones only the nearest above and the nearest below the
  // last confirmed close are drawn (a zone holding the price counts on the side of its current role).
  const price = bars[bars.length - 1]!.c;
  let above: Zone | undefined, below: Zone | undefined;
  for (const z of targets) {
    if (z.bottom > price || (z.top > price && z.role === "R")) { if (!above || z.bottom < above.bottom) above = z; }
    else if (!below || z.top > below.top) below = z;
  }
  return [...map, ...(above ? [above] : []), ...(below ? [below] : [])];
}

/** Older sessions from the 15-minute history in front of the live feed's own candles. */
export function withZoneHistory(history: readonly ZBar[], live: readonly ZBar[]): ZBar[] {
  const first = live[0]?.day;
  return first ? [...history.filter((b) => b.day < first), ...live] : [...history];
}
