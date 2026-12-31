/** Rows per page in each watchlist section (the user's number). */
export const WATCH_PAGE_SIZE = 6;
export const ETF_LEAD = ["SPY", "QQQ", "IWM"] as const;
/** Index funds lead each side by its day move; other funds follow by the same order. */
export function etfWatchOrder<T extends { symbol: string; dayPct: number }>(rows: readonly T[], dir: "LONG" | "SHORT"): T[] {
  const lead = new Set<string>(ETF_LEAD);
  const sign = dir === "LONG" ? 1 : -1;
  return rows.filter((r) => (r.dayPct >= 0 ? "LONG" : "SHORT") === dir)
    .sort((a, b) => Number(lead.has(b.symbol)) - Number(lead.has(a.symbol)) || sign * (b.dayPct - a.dayPct) || a.symbol.localeCompare(b.symbol));
}
export function watchPage<T>(rows: readonly T[], page: number): T[] {
  return rows.slice(page * WATCH_PAGE_SIZE, (page + 1) * WATCH_PAGE_SIZE);
}
export type Slot<T> = { key: string; sig: string; row: T };
/**
 * The order to show: rows already on screen keep their relative order (with the newest data) while their setup
 * signature is unchanged; a new row, or one whose setup changed, is slotted in where the sort puts it. Rows gone
 * from `sorted` leave at once, except those in `held` (still awaiting their check), which keep their place.
 */
export function steadyOrder<T>(previous: readonly Slot<T>[], sorted: readonly Slot<T>[], held: ReadonlySet<string> = new Set()): Slot<T>[] {
  const now = new Map(sorted.map((s) => [s.key, s]));
  const out: Slot<T>[] = [];
  for (const p of previous) {
    const cur = now.get(p.key);
    if (cur ? cur.sig === p.sig : held.has(p.key)) out.push(cur ?? p);
  }
  const placed = new Set(out.map((s) => s.key));
  sorted.forEach((s, i) => {
    if (placed.has(s.key)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const before = sorted[j];
      if (before && placed.has(before.key)) { at = out.findIndex((o) => o.key === before.key) + 1; break; }
    }
    out.splice(at, 0, s);
    placed.add(s.key);
  });
  return out;
}

export type Readiness = "NOW" | "WAIT";
/**
 * Display only: what a watchlist row asks of the user right now, from the scan status and the chart engine's state.
 * NOW = an entry is on, or price is at its pullback; WAIT = every gate passes but there is nothing to do yet.
 */
export function readinessOf(status: "FRESH" | "TAP" | "WAIT" | "PRE" | undefined, engine: string | undefined): { key: Readiness; word: string } | null {
  if (engine === "TRIGGERED") return { key: "NOW", word: "Entry on" };
  if (status === "FRESH") return { key: "NOW", word: "At pullback" };
  if (status === "TAP") return { key: "NOW", word: "8 EMA tap" };
  if (status === "WAIT") return { key: "WAIT", word: "Wait" };
  if (status === "PRE") return { key: "WAIT", word: "Premarket" };
  return engine === "READY" ? { key: "NOW", word: "Get ready" } : null;
}
