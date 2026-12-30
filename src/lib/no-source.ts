// Tickers the price source no longer trades (renamed, merged or delisted) and tickers whose prices are older than
// the rest: named plainly on the page, and not asked for again on every scan.
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const dayText = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });

/** A feed whose newest candle is this many days old has no live source: the ticker stopped trading there. */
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
/** One status line: what has no source, what failed just now, and what is older than the rest. Empty when all is well. */
export function feedNotice(failed: readonly string[], stale: readonly string[] = []): string {
  const gone = failed.filter((s) => knownNoSource(s)), down = failed.filter((s) => !knownNoSource(s));
  const goneText = gone.map((s) => { const t = knownNoSource(s)?.lastTrade; return t ? `${s} (last traded ${dayText.format(new Date(t * 1000))})` : s; });
  return [
    gone.length ? `Not trading at the price source: ${some(goneText)}` : "",
    down.length ? `Prices unavailable right now: ${some(down)}` : "",
    stale.length ? `Older prices: ${some([...stale])}` : "",
  ].filter(Boolean).join(" · ");
}
