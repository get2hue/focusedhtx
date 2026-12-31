// Confirmed missing recent candles are skipped quietly, not asked for again on every scan.
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const dayText = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });

/** Age threshold for missing recent source candles; not evidence a ticker stopped trading. */
export const NO_SOURCE_DAYS = 10;
/** A ticker found without a source is not asked for again for this long. */
const REMEMBER_MS = 6 * 60 * 60 * 1000;
const known = new Map<string, { at: number; lastTrade: number | null }>();

export class NoSourceError extends Error {
  constructor(readonly symbol: string, readonly lastTrade: number | null) { super(`${symbol} has no prices at the source`); }
}
/** The price route's "no source" answer ({ noSource: true, lastTrade }), or null for anything else. */
export function readNoSource(json: unknown): { lastTrade: number | null } | null {
  const j = json as { noSource?: unknown; lastTrade?: unknown } | null;
  return j && j.noSource === true ? { lastTrade: typeof j.lastTrade === "number" ? j.lastTrade : null } : null;
}
export function markNoSource(symbol: string, lastTrade: number | null, now = Date.now()): void { known.set(symbol, { at: now, lastTrade }); }
export function knownNoSource(symbol: string, now = Date.now()): { lastTrade: number | null } | null {
  const hit = known.get(symbol);
  if (!hit) return null;
  if (now - hit.at > REMEMBER_MS) { known.delete(symbol); return null; }
  return hit;
}
/** Throws for a ticker already known to have no source, and for a reply that says so (remembering it). */
export function guardNoSource(symbol: string, json?: unknown): void {
  const hit = json === undefined ? knownNoSource(symbol) : readNoSource(json);
  if (!hit) return;
  if (json !== undefined) markNoSource(symbol, hit.lastTrade);
  throw new NoSourceError(symbol, hit.lastTrade);
}
/** Tickers whose newest price is from an earlier trading day than the newest one in the list. */
export function staleSymbols(newest: readonly (readonly [symbol: string, t: number])[]): string[] {
  const rows = newest.filter(([, t]) => Number.isFinite(t) && t > 0);
  if (!rows.length) return [];
  const latest = dayKey.format(new Date(Math.max(...rows.map(([, t]) => t)) * 1000));
  return rows.filter(([, t]) => dayKey.format(new Date(t * 1000)) < latest).map(([sym, t]) => `${sym} (${dayText.format(new Date(t * 1000))})`);
}
const some = (list: readonly string[], max = 4) => (list.length > max ? `${list.slice(0, max).join(", ")} +${list.length - max}` : list.join(", "));
/** Missing-source tickers are quiet; genuine temporary failures remain reportable. */
export function reportableFailures(failed: readonly string[]): string[] {
  return failed.filter((symbol) => !knownNoSource(symbol));
}
/** One status line for temporary failures and older available prices. */
export function feedNotice(failed: readonly string[], stale: readonly string[] = []): string {
  const down = reportableFailures(failed);
  return [
    down.length ? `Prices unavailable right now: ${some(down)}` : "",
    stale.length ? `Older prices: ${some([...stale])}` : "",
  ].filter(Boolean).join(" · ");
}
