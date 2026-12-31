// Which stocks the board follows live. Entries are only called for a stock whose chart is loaded, and the page
// cannot load a live chart for the whole list, so the places go to the stocks closest to an entry.
// The scan's 5-minute closes of every stock are run through the same engine (core rules and the early pass) as a
// rough pre-check: it only decides who gets a chart. The real chart, with full candles, makes every call.
import { DEFAULT_SETTINGS, EARLY_SETTINGS, ELLY_CONFIG as C } from "./config";
import { analyze, type EBar } from "./engine";
import type { DayRange, Gap } from "./gaps";
import type { EarlyScan } from "./early";
import type { Live } from "./live";

/** 0 = the pre-check has a fresh entry, 1 = at its pullback, 2 = levels broken and waiting for the pullback. */
export type ScreenRank = 0 | 1 | 2;

/** Candles built from closes alone: each opens where the last one closed. */
const closeBars = (g: Gap): EBar[] => g.line.map((c, i) => { const o = i ? g.line[i - 1]! : c; return { t: g.lt[i]!, o, h: Math.max(o, c), l: Math.min(o, c), c }; });

/** The pre-check of one stock, or null when its closes show nothing near an entry. */
export function screenOf(g: Gap, exact: DayRange | null | undefined, now: number): ScreenRank | null {
  if (!exact || g.line.length === 0) return null;
  const fiveMin = closeBars(g), daily: EBar[] = [{ t: g.open - 86400, o: g.prev, h: exact.pdh, l: exact.pdl, c: g.prev }];
  let rank: ScreenRank | null = null;
  const take = (r: ScreenRank) => { rank = rank == null || r < rank ? r : rank; };
  for (const settings of [DEFAULT_SETTINGS, EARLY_SETTINGS]) {
    const a = analyze({ symbol: g.symbol, fiveMin, daily, settings });
    const trigger = a.alerts.filter((x) => x.kind === "TRIGGER").at(-1);
    if (a.state === "TRIGGERED" && trigger && now - trigger.t <= C.board.freshMin * 60) take(0);
    else if (a.state === "READY") take(1);
    else if (a.state === "WATCH") take(2);
  }
  return rank;
}

export function screenRanks(gaps: readonly Gap[], exact: Record<string, DayRange | undefined>, now: number): Map<string, ScreenRank> {
  const out = new Map<string, ScreenRank>();
  for (const g of gaps) { const r = screenOf(g, exact[g.symbol], now); if (r != null) out.set(g.symbol, r); }
  return out;
}

/** The board's places, in order: the stocks already in a lane (so a called setup never drops off), the pre-check's
 *  picks (entry, then pullback, then waiting; nearest their pullback first), every other stock past its levels by its
 *  distance from the pullback, then whatever `rest` adds (the morning picks and the scan's own order). */
export function boardPlan({ sticky, ranks, live, early, rest, count = C.boardCount, directions }: {
  sticky: readonly string[]; ranks: ReadonlyMap<string, ScreenRank>; live: readonly Live[]; early: readonly EarlyScan[]; rest: readonly string[]; count?: number; directions?: ReadonlyMap<string, "LONG" | "SHORT">;
}): string[] {
  const away = new Map<string, number>();
  for (const l of live) if (l.outsideDay && l.outOfMiddle) away.set(l.symbol, Math.abs(l.fromPct));
  for (const e of early) away.set(e.symbol, Math.min(away.get(e.symbol) ?? Infinity, e.awayPct));
  const d = (s: string) => away.get(s) ?? Infinity;
  const hot = [...ranks].sort((a, b) => a[1] - b[1] || d(a[0]) - d(b[0]) || a[0].localeCompare(b[0])).map((x) => x[0]);
  const near = [...away].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map((x) => x[0]);
  const ordered = [...new Set([...sticky, ...hot, ...near, ...rest])];
  const selected = [...new Set(sticky)].slice(0, count);
  const sides = new Map<string, "LONG" | "SHORT">(directions);
  for (const l of live) if (l.dir) sides.set(l.symbol, l.dir);
  for (const e of early) if (e.dir && !sides.has(e.symbol)) sides.set(e.symbol, e.dir);
  // Chart confirmation must cover both sides: a selloff can otherwise consume every place
  // before any bullish candidate gets its candles. Keep ranking within each side, then fill
  // unused places from the original order; never manufacture a setup or discard a called one.
  const perSide = Math.floor(count / 2);
  for (const side of ["LONG", "SHORT"] as const) {
    let held = selected.filter((s) => sides.get(s) === side).length;
    for (const symbol of ordered) {
      if (held >= perSide || selected.length >= count) break;
      if (sides.get(symbol) !== side || selected.includes(symbol)) continue;
      selected.push(symbol); held++;
    }
  }
  for (const symbol of ordered) {
    if (selected.length >= count) break;
    if (!selected.includes(symbol)) selected.push(symbol);
  }
  const included = new Set(selected);
  return ordered.filter((s) => included.has(s));
}
