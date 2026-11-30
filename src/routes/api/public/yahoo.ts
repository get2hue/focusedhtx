import { createFileRoute } from "@tanstack/react-router";

const ALLOWED_SYMBOLS = new Set([
  "SPY", "QQQ", "IWM",
  "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA",
]);

const YAHOO_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json,text/plain,*/*",
};

// Public, read-only market data: any origin may read it so the downloaded
// standalone dashboard file can load prices too.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

async function fetchYahooChart(symbol: string): Promise<Response> {
  const hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
  let lastStatus = 502;
  let lastError = "Yahoo Finance request failed";

  for (const host of hosts) {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1m&includePrePost=true`;
    try {
      const upstream = await fetch(url, { headers: YAHOO_HEADERS });
      if (upstream.ok) {
        const body = await upstream.text();
        return new Response(body, {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=10",
            ...CORS_HEADERS,
          },
        });
      }
      lastStatus = upstream.status;
      lastError = `Yahoo Finance returned HTTP ${upstream.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Network error reaching Yahoo Finance";
    }
  }

  return Response.json(
    { error: lastError, symbol },
    { status: lastStatus >= 400 ? lastStatus : 502, headers: CORS_HEADERS },
  );
}

export const Route = createFileRoute("/api/public/yahoo")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS_HEADERS }),
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const raw = (url.searchParams.get("symbol") ?? "").trim().toUpperCase();
        if (!ALLOWED_SYMBOLS.has(raw)) {
          return Response.json(
            { error: "Invalid symbol." },
            { status: 400, headers: CORS_HEADERS },
          );
        }
        return fetchYahooChart(raw);
      },
    },
  },
});