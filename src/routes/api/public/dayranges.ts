import { createFileRoute } from "@tanstack/react-router";
import { customMarketSymbol } from "@/lib/market-symbol";
import { rangeBefore, type DailyChart, type HighLow } from "@/lib/elly/dayrange";

// Yesterday's exact high and low (the exchange's daily bar) for up to 20 stocks in one request, for
// the morning scan on the EllyD page. The answer for a day cannot change, so each stock's is kept at
// the edge for the rest of that day and shared by everyone. Public prices only.
const MAX_SYMBOLS = 20;
const KEEP_SEC = 12 * 3600;
/** The day asked about is the newest session: at most this far back (a long weekend) or ahead (time zones). */
const DAY_BACK = 8, DAY_AHEAD = 2;
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json,text/plain,*/*",
};
const CORS_HEADERS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };

async function rangeOf(symbol: string, day: string, edge: Cache | undefined): Promise<HighLow | null> {
  const key = new Request(`https://edge-cache.local/dayrange/${encodeURIComponent(symbol)}/${day}`);
  if (edge) {
    try {
      const hit = await edge.match(key);
      if (hit) return (await hit.json()) as HighLow;
    } catch { /* fall through to a fresh download */ }
  }
  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    try {
      const upstream = await fetch(`https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?range=10d&interval=1d`, { headers: HEADERS });
      if (!upstream.ok) continue;
      const range = rangeBefore((await upstream.json()) as DailyChart, day);
      if (range && edge) {
        try { await edge.put(key, Response.json(range, { headers: { "Cache-Control": `public, max-age=${KEEP_SEC}` } })); } catch { /* caching is optional */ }
      }
      return range;
    } catch { /* try the next host */ }
  }
  return null;
}

export const Route = createFileRoute("/api/public/dayranges")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS_HEADERS }),
      GET: async ({ request }) => {
        const params = new URL(request.url).searchParams;
        const day = params.get("day") ?? "";
        const symbols = [...new Set((params.get("symbols") ?? "").toUpperCase().split(",").map((s) => s.trim()).filter(Boolean))];
        // Only a recent day is answered: an arbitrary date would get past the kept copies and reach the price source every time.
        const age = (Date.now() - Date.parse(`${day}T12:00:00Z`)) / 86400000;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(age > -DAY_AHEAD && age < DAY_BACK) || !symbols.length || symbols.length > MAX_SYMBOLS || !symbols.every((s) => customMarketSymbol.safeParse(s).success)) {
          return Response.json({ error: "Invalid request." }, { status: 400, headers: CORS_HEADERS });
        }
        const edge = (globalThis as { caches?: { default?: Cache } }).caches?.default;
        const found = await Promise.all(symbols.map((s) => rangeOf(s, day, edge)));
        const ranges: Record<string, HighLow> = {};
        symbols.forEach((s, i) => { const r = found[i]; if (r) ranges[s] = r; });
        return Response.json({ ranges }, { headers: { "Cache-Control": "public, max-age=300", ...CORS_HEADERS } });
      },
    },
  },
});
