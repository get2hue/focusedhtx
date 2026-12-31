import { auditYahooCandles, compareYahooCandles, dropSnapshotRow, liveMarketNow, marketHistoryTtl } from "./market-data-check";
import { NO_SOURCE_DAYS } from "./no-source";

/** Yahoo has no recent usable candles. This does not establish that a ticker is delisted. */
export class NoSourceAtYahoo extends Error {
  readonly noSource = true;
  constructor(readonly lastTrade: number | null) { super("No recent usable Yahoo candles for this ticker"); }
}
const lastTradeOf = (json: unknown): number | null => { const t = (json as { chart?: { result?: { meta?: { regularMarketTime?: unknown } }[] } })?.chart?.result?.[0]?.meta?.regularMarketTime; return typeof t === "number" ? t : null; };

const nowOld = (t: number) => Date.now() / 1000 - t > NO_SOURCE_DAYS * 86400;

const HEADERS = { "User-Agent": "Mozilla/5.0", Accept: "application/json" };
/**
 * Two separately fetched Yahoo hosts, not two independent market-data providers.
 * Self-heal: a reply that fails, disagrees or has no second copy is downloaded again from both hosts,
 * past the cache (`fresh` skips the cache from the start). A repaired reply is still only real Yahoo
 * candles that two replies agree on; prices are never averaged, patched or estimated.
 */
export async function verifiedYahooChart(symbol: string, query: string, interval: string, fresh = false) {
  const fetchHost = async (host: string, cacheSecond: boolean, read: boolean) => {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?${query}`;
    const edge = cacheSecond ? (globalThis as { caches?: { default?: Cache } }).caches?.default : undefined;
    const key = new Request(`https://market-verification.local/${encodeURIComponent(symbol)}/${encodeURIComponent(query)}`);
    if (edge && read) { try { const hit = await edge.match(key); if (hit) return await hit.json(); } catch { /* re-fetch */ } }
    const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!response.ok) throw new Error(`Price source returned ${response.status}`);
    const json: unknown = dropSnapshotRow(await response.json(), interval);
    if (edge && !auditYahooCandles(json, symbol, undefined, interval).issues.length) {
      try { await edge.put(key, Response.json(json, { headers: { "Cache-Control": `public, max-age=${Math.floor(marketHistoryTtl() / 1000)}` } })); } catch { /* optional cache */ }
    }
    return json;
  };
  const attempt = async (read: boolean) => {
    const [primary, secondary] = await Promise.allSettled([fetchHost("query1.finance.yahoo.com", false, false), fetchHost("query2.finance.yahoo.com", true, read)]);
    const a = primary.status === "fulfilled" ? auditYahooCandles(primary.value, symbol, undefined, interval) : null;
    const b = secondary.status === "fulfilled" ? auditYahooCandles(secondary.value, symbol, undefined, interval) : null;
    const cleanA = !!a && !a.issues.length, cleanB = !!b && !b.issues.length;
    // Empty history can be a transient feed failure. Only remember it when both hosts
    // also report an old source price; never let one missing range disable a live ticker.
    if (a && b && !a.bars.length && !b.bars.length && primary.status === "fulfilled" && secondary.status === "fulfilled") {
      const ta = lastTradeOf(primary.value), tb = lastTradeOf(secondary.value), cutoff = Date.now() / 1000 - NO_SOURCE_DAYS * 86400;
      if (ta != null && tb != null && ta < cutoff && tb < cutoff) throw new NoSourceAtYahoo(Math.max(ta, tb));
    }
    if (!cleanA && !cleanB) return { ok: false as const, reason: !a && !b ? "Price source unavailable; try again shortly" : "Both price copies failed candle validation" };
    const comparison = cleanA && cleanB ? compareYahooCandles(a!.bars, b!.bars, interval, Date.now() / 1000, fresh) : { compared: 0, issues: [] };
    if (comparison.issues.length) return { ok: false as const, reason: "Price copies disagree; refusing unconfirmed candles" };
    const json = cleanA && primary.status === "fulfilled" ? primary.value : secondary.status === "fulfilled" ? secondary.value : null;
    return { ok: true as const, json, bars: cleanA ? a!.bars : b!.bars, compared: comparison.compared, both: cleanA && cleanB };
  };
  let result = await attempt(!fresh), healed = false;
  const oldHistory = interval !== "1mo" && result.ok && result.bars.at(-1) != null && nowOld(result.bars.at(-1)!.t);
  if (!result.ok || !result.both || oldHistory) {
    const again = await attempt(false);
    if (again.ok && (!result.ok || again.both)) { result = again; healed = true; }
  }
  if (!result.ok) throw new Error(result.reason);
  const last = result.bars.at(-1), now = Date.now() / 1000;
  if (last != null && now - last.t > NO_SOURCE_DAYS * 86400 && interval !== "1mo") {
    const sourceTime = lastTradeOf(result.json);
    if (sourceTime != null && !nowOld(sourceTime)) throw new Error("Yahoo history is old despite a recent source price; retry the history feed");
    throw new NoSourceAtYahoo(sourceTime ?? last.t);
  }
  const minutes = Number.parseInt(interval, 10) * (interval.endsWith("h") ? 60 : 1);
  const stale = !["1d", "1wk", "1mo"].includes(interval) && liveMarketNow(now) && last != null && now - last.t > minutes * 60 + 15 * 60;
  return { json: result.json, verification: { status: stale ? "stale" : result.compared ? "matched" : "single-source", compared: result.compared, checkedAt: now, latest: last?.t ?? null, ...(healed ? { healed: true } : {}), provider: "Yahoo Finance", method: `Separate query1/query2 requests; ${fresh ? "all available" : "last 12"} closed candles; forming candle validated, not compared` } };
}
