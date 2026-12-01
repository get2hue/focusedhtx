import { createFileRoute } from "@tanstack/react-router";
import { customMarketSymbol } from "@/lib/market-symbol";

// Today's 5-minute prices (premarket included) and yesterday's close for up to 20 stocks in one
// request, for the premarket gappers list on the EllyD page. Public prices only.
const MAX_SYMBOLS = 20;
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json,text/plain,*/*",
};
const CORS_HEADERS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };

type Spark = {
  spark?: {
    result?: {
      symbol?: string;
      response?: {
        meta?: { previousClose?: number; chartPreviousClose?: number; longName?: string; shortName?: string; currentTradingPeriod?: { regular?: { start?: number; end?: number } } };
        timestamp?: number[];
        indicators?: { quote?: { close?: (number | null)[] }[] };
      }[];
    }[];
  };
};

function slim(json: Spark) {
  const feeds = [];
  for (const row of json.spark?.result ?? []) {
    const r = row.response?.[0];
    const prev = r?.meta?.previousClose ?? r?.meta?.chartPreviousClose;
    const open = r?.meta?.currentTradingPeriod?.regular?.start, end = r?.meta?.currentTradingPeriod?.regular?.end;
    const ts = r?.timestamp, closes = r?.indicators?.quote?.[0]?.close;
    if (!row.symbol || typeof prev !== "number" || typeof open !== "number" || !Array.isArray(ts) || !Array.isArray(closes)) continue;
    const t: number[] = [], c: (number | null)[] = [];
    for (let i = 0; i < ts.length; i++) {
      const at = ts[i], v = closes[i];
      // After-hours prices are left out: the list is about the premarket and the session.
      if (typeof at !== "number" || (typeof end === "number" && at >= end)) continue;
      t.push(at);
      c.push(typeof v === "number" ? Math.round(v * 1e4) / 1e4 : null);
    }
    feeds.push({ symbol: row.symbol, name: r?.meta?.shortName ?? r?.meta?.longName ?? row.symbol, prev, open, t, c });
  }
  return feeds;
}

export const Route = createFileRoute("/api/public/gappers")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS_HEADERS }),
      GET: async ({ request }) => {
        const raw = (new URL(request.url).searchParams.get("symbols") ?? "").toUpperCase().split(",").map((s) => s.trim()).filter(Boolean);
        const symbols = [...new Set(raw)];
        if (!symbols.length || symbols.length > MAX_SYMBOLS || !symbols.every((s) => customMarketSymbol.safeParse(s).success)) {
          return Response.json({ error: "Invalid symbols." }, { status: 400, headers: CORS_HEADERS });
        }
        let status = 502;
        for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
          try {
            const upstream = await fetch(`https://${host}/v7/finance/spark?symbols=${encodeURIComponent(symbols.join(","))}&range=1d&interval=5m&includePrePost=true`, { headers: HEADERS });
            if (upstream.ok) {
              return Response.json({ feeds: slim((await upstream.json()) as Spark) }, { headers: { "Cache-Control": "public, max-age=30", ...CORS_HEADERS } });
            }
            status = upstream.status;
          } catch { /* try the next host */ }
        }
        return Response.json({ error: "Prices could not be loaded." }, { status: status >= 400 ? status : 502, headers: CORS_HEADERS });
      },
    },
  },
});
