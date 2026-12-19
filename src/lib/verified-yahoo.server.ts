import { auditYahooCandles, compareYahooCandles, liveMarketNow, marketHistoryTtl } from "./market-data-check";

const HEADERS = { "User-Agent": "Mozilla/5.0", Accept: "application/json" };
/** Two separately fetched Yahoo hosts, not two independent market-data providers. */
export async function verifiedYahooChart(symbol: string, query: string, interval: string) {
  const fetchHost = async (host: string, cacheSecond: boolean) => {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?${query}`;
    const edge = cacheSecond ? (globalThis as { caches?: { default?: Cache } }).caches?.default : undefined;
    const key = new Request(`https://market-verification.local/${encodeURIComponent(symbol)}/${encodeURIComponent(query)}`);
    if (edge) { try { const hit = await edge.match(key); if (hit) return await hit.json(); } catch { /* re-fetch */ } }
    const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!response.ok) throw new Error(`Price source returned ${response.status}`);
    const json: unknown = await response.json();
    if (edge && !auditYahooCandles(json, symbol).issues.length) {
      try { await edge.put(key, Response.json(json, { headers: { "Cache-Control": `public, max-age=${Math.floor(marketHistoryTtl() / 1000)}` } })); } catch { /* optional cache */ }
    }
    return json;
  };
  const [primary, secondary] = await Promise.allSettled([fetchHost("query1.finance.yahoo.com", false), fetchHost("query2.finance.yahoo.com", true)]);
  const a = primary.status === "fulfilled" ? auditYahooCandles(primary.value, symbol) : null;
  const b = secondary.status === "fulfilled" ? auditYahooCandles(secondary.value, symbol) : null;
  const cleanA = a && !a.issues.length, cleanB = b && !b.issues.length;
  if (!cleanA && !cleanB) throw new Error("Both price copies failed candle validation");
  const selected = cleanA && primary.status === "fulfilled" ? primary.value : secondary.status === "fulfilled" ? secondary.value : null;
  const comparison = cleanA && cleanB ? compareYahooCandles(a.bars, b.bars, interval) : { compared: 0, issues: [] };
  if (comparison.issues.length) throw new Error("Price copies disagree; refusing unconfirmed candles");
  const bars = cleanA ? a.bars : b!.bars;
  const last = bars.at(-1), now = Date.now() / 1000;
  const minutes = Number.parseInt(interval, 10) * (interval.endsWith("h") ? 60 : 1);
  const stale = !["1d", "1wk", "1mo"].includes(interval) && liveMarketNow(now) && last != null && now - last.t > minutes * 60 + 15 * 60;
  return { json: selected, verification: { status: stale ? "stale" : comparison.compared ? "matched" : "single-source", compared: comparison.compared, checkedAt: now, latest: last?.t ?? null, provider: "Yahoo Finance", method: "Separate query1/query2 requests; last 12 closed candles; forming candle excluded" } };
}