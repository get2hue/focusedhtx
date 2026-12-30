import { createFileRoute } from "@tanstack/react-router";
import { customMarketSymbol } from "@/lib/market-symbol";
import { PRICE_BATCH_SYMBOLS, PRICE_BATCH_RANGES } from "@/lib/market-batch";
import { marketHistoryTtl } from "@/lib/market-data-check";
import { NoSourceAtYahoo, verifiedYahooChart } from "@/lib/verified-yahoo.server";

// Mirrors the symbol lists in dashboard/team2trading-dashboard.html.
const ALLOWED_SYMBOLS = new Set([
  "SPY", "QQQ", "IWM", "DIA", "TQQQ", "SQQQ", "SOXL", "SOXS", "UVXY", "VXX", "SPXL", "SPXU",
  "TNA", "TZA", "FAS", "FAZ", "TECL", "TECS", "FNGU", "FNGD", "LABU", "LABD", "BOIL", "KOLD",
  "YINN", "YANG", "EDC", "EDZ", "NUGT", "DUST", "JNUG", "JDST", "GUSH", "DRIP", "NRGU", "NRGD",
  "XLF", "XLK", "XLE", "XLV", "XLI", "XLP", "XLU", "XLY", "XLB", "XLRE", "XLC", "SMH",
  "SOXX", "ARKK", "TLT", "HYG", "GLD", "SLV", "USO", "UNG", "KRE", "XBI", "XOP", "GDX",
  "GDXJ", "URA", "TAN", "LIT", "XRT", "ITA", "JETS", "IGV", "FDN", "AAPL", "MSFT", "NVDA",
  "AMZN", "GOOGL", "GOOG", "META", "TSLA", "AVGO", "ORCL", "CRM", "AMD", "NFLX", "ADBE", "INTU", "INTC",
  "IBM", "CSCO", "TXN", "QCOM", "AMAT", "LRCX", "MU", "KLAC", "SNPS", "CDNS", "MRVL", "ARM",
  "ASML", "TSM", "ANET", "NXPI", "MCHP", "ON", "CRDO", "TSEM", "WDC", "STX", "DELL", "SMCI",
  "HPQ", "HPE", "P", "PLTR", "PANW", "CRWD", "FTNT", "SNOW", "DDOG", "NET", "ZS", "OKTA",
  "MDB", "TEAM", "WDAY", "NOW", "SHOP", "APP", "PATH", "AI", "SOUN", "BBAI", "UPST", "COIN",
  "HOOD", "MSTR", "MARA", "RIOT", "CLSK", "PYPL", "XYZ", "AFRM", "SOFI", "NU", "RDDT", "SPOT",
  "ROKU", "PINS", "SNAP", "ZM", "PTON", "DKNG", "RBLX", "U", "TTWO", "UBER", "LYFT", "DASH",
  "ABNB", "BKNG", "EXPE", "GME", "AMC", "DJT", "OPEN", "RKLB", "LUNR", "ASTS", "JOBY", "ACHR",
  "IONQ", "RGTI", "QBTS", "RIVN", "LCID", "NIO", "XPEV", "LI", "F", "GM", "LLY", "NVO",
  "UNH", "JNJ", "PFE", "MRK", "ABBV", "AMGN", "GILD", "REGN", "VRTX", "ISRG", "BIIB", "DXCM",
  "ZBH", "MDT", "SYK", "BSX", "EW", "TMO", "MRNA", "BNTX", "HIMS", "CRSP", "BEAM", "NTLA",
  "JPM", "BAC", "GS", "MS", "C", "WFC", "AXP", "V", "MA", "COF", "SCHW", "BLK",
  "BX", "KKR", "APO", "ARES", "CME", "ICE", "PS", "XOM", "CVX", "COP", "EOG", "SLB",
  "OXY", "MPC", "VLO", "PSX", "EQT", "KMI", "WMB", "BE", "ENPH", "FSLR", "NEE", "DUK",
  "CEG", "VST", "WMT", "COST", "TGT", "HD", "LOW", "MCD", "SBUX", "CMG", "DIS", "NKE",
  "LULU", "DECK", "CROX", "PG", "KO", "PEP", "MDLZ", "KHC", "GIS", "CL", "MNST", "STZ",
  "EL", "TPR", "RL", "RCL", "CCL", "NCLH", "MAR", "HLT", "CAT", "DE", "BA", "LMT",
  "RTX", "GD", "NOC", "HON", "GE", "MMM", "EMR", "ETN", "PH", "ROK", "CARR", "OTIS",
  "JCI", "UNP", "NSC", "CSX", "UPS", "FDX", "DAL", "UAL", "AAL", "LUV", "T", "VZ",
  "TMUS", "CHTR", "CMCSA", "WBD", "PSKY", "BABA", "JD", "PDD", "BIDU", "BILI", "FUTU",
  "ABT", "ACN", "AIG", "AMT", "BMY", "CVS", "DHR", "LIN", "MET", "MO", "PM", "SO", "SPG", "USB", "ADI", "ADP", "ADSK", "AEP", "AXON", "AZN", "BKR", "CCEP", "CDW", "CPRT", "CSGP", "CTAS", "CTSH", "EXC", "FANG", "FAST", "GEHC", "GFS", "IDXX", "KDP", "MELI", "ODFL", "ORLY", "PAYX", "PCAR", "ROP", "ROST", "TRI", "TTD", "VRSK", "XEL", "ELV", "CI", "PGR", "CB", "TJX", "BDX", "ZTS", "ADM", "MCK", "HCA", "NEM", "FCX", "GEV",
]);

// "daily" returns the exchange's official daily bars instead of minute bars.
// "potter-h" / "potter-m" feed the Potter page: a year of hourly bars and a month of 5-minute bars,
// both with premarket and after-hours included.
const ALLOWED_RANGES = new Set(["5d", "1d", "daily", "potter-h", "potter-30", "potter-m", "potter-mo", "matty-d", "elly-m", "elly-d", "elly-1", "elly-h", "elly-15", "zones-15"]);
const SLOW_RANGES = new Set(["potter-h", "potter-30", "potter-m", "potter-mo", "matty-d", "elly-d", "elly-h", "elly-15", "zones-15"]);
const RANGE_QUERY: Record<string, string> = {
  daily: "range=10d&interval=1d",
  "potter-h": "range=1y&interval=1h&includePrePost=true",
  // Half-hour bars, so hourly candles can start on the hour like a charting platform draws them (the hourly feed starts them at :30).
  "potter-30": "range=60d&interval=30m&includePrePost=true",
  "potter-m": "range=1mo&interval=5m&includePrePost=true",
  "potter-mo": "range=20y&interval=1mo",
  // The Matty page: two years of exchange daily bars (weekly candles are built from them).
  "matty-d": "range=2y&interval=1d",
  // The EllyD page: five days of 5-minute bars with premarket (10-minute candles are built from them),
  // three months of daily bars, and today's 1-minute bars for the opening 3-minute trigger.
  "elly-m": "range=5d&interval=5m&includePrePost=true",
  "elly-d": "range=3mo&interval=1d",
  "elly-1": "range=1d&interval=1m&includePrePost=true",
  // A month of regular-session hourly bars for the Session movers' 1hr and 4hr mini charts.
  "elly-h": "range=1mo&interval=1h",
  // Five regular sessions of 15-minute bars for the Session movers' 15min mini chart.
  "elly-15": "range=5d&interval=15m",
  // Sixty days of regular-session 15-minute bars for the Focused chart's daily zones (older untouched zones).
  "zones-15": "range=60d&interval=15m",
};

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
  "Access-Control-Expose-Headers": "X-Candle-Verification",
};

// The Potter page reads only time and open/high/low/close, so its year-long feeds are cut down to
// those before they travel to the browser (about half the size, less to parse on a phone).
function slimChart(body: string, withVolume = false): string {
  try {
    const res = JSON.parse(body)?.chart?.result?.[0];
    const q = res?.indicators?.quote?.[0];
    if (!Array.isArray(res?.timestamp) || !q) return body;
    const r = (a: unknown) => (Array.isArray(a) ? a.map((v) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : null)) : []);
    const quote = { open: r(q.open), high: r(q.high), low: r(q.low), close: r(q.close), ...(withVolume ? { volume: q.volume } : {}) };
    const parsed = JSON.parse(body);
    return JSON.stringify({ verification: parsed.verification, chart: { result: [{ meta: res.meta, timestamp: res.timestamp, indicators: { quote: [quote] } }] } });
  } catch {
    return body;
  }
}

/** A price source that does not answer is given up on, so one stuck download cannot hold a whole scan. */
const UPSTREAM_MS = 8000;
/** A scan asks for several stocks' history feeds in one request: this many stocks and feeds at most. */
const BATCH_SYMBOLS = PRICE_BATCH_SYMBOLS, BATCH_RANGES = PRICE_BATCH_RANGES;

/** Slow-moving feeds (hourly, daily, monthly history) are kept at the edge for ten minutes, so a
 *  repeat scan or a reload is answered at once and Yahoo is asked far less often. */
/** `fresh` (the heartbeat's self-heal) skips the kept copy, downloads again and replaces it. */
async function cachedChart(symbol: string, range: string, fresh = false): Promise<Response> {
  const edge = SLOW_RANGES.has(range) ? (globalThis as { caches?: { default?: Cache } }).caches?.default : undefined;
  const key = new Request(`https://edge-cache.local/yahoo/v2/${encodeURIComponent(symbol)}/${range}`);
  if (edge && !fresh) {
    try { const hit = await edge.match(key); if (hit) return hit; } catch { /* fall through to a fresh download */ }
  }
  const reply = range === "zones-15" ? await zoneChart(symbol, fresh) : await fetchYahooChart(symbol, range, fresh);
  if (edge && reply.ok) {
    try { await edge.put(key, reply.clone()); } catch { /* caching is optional */ }
  }
  return reply;
}

const nyDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const nyClock = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Regular trading hours, 09:30 to 16:00 New York time. */
function inRegularHours(t: number): boolean {
  const [h, m] = nyClock.format(t * 1000).split(":").map(Number);
  const min = (h ?? 0) * 60 + (m ?? 0);
  return min >= 570 && min < 960;
}
/**
 * The zones' 15-minute history with every regular-session candle held inside its day's official high and low (three
 * months of exchange daily bars): a stray print in the candle feed would otherwise become a zone.
 */
async function zoneChart(symbol: string, fresh = false): Promise<Response> {
  const [bars, daily] = await Promise.all([fetchYahooChart(symbol, "zones-15", fresh), cachedChart(symbol, "elly-d", fresh).catch(() => null)]);
  if (!bars.ok || !daily?.ok) return bars;
  try {
    type Slim = { chart: { result: { timestamp: number[]; indicators: { quote: Record<"open" | "high" | "low" | "close", (number | null)[]>[] } }[] } };
    const fine = (JSON.parse(await bars.clone().text()) as Slim).chart.result[0]!, day = (JSON.parse(await daily.text()) as Slim).chart.result[0]!;
    const q = fine.indicators.quote[0]!, dq = day.indicators.quote[0]!, range = new Map<string, [number, number]>();
    day.timestamp.forEach((t, i) => { const h = dq.high[i], l = dq.low[i]; if (typeof h === "number" && typeof l === "number" && h >= l) range.set(nyDay.format(t * 1000), [l, h]); });
    fine.timestamp.forEach((t, i) => {
      // Extended-hours candles trade outside the day's official range: left as they are.
      const r = inRegularHours(t) ? range.get(nyDay.format(t * 1000)) : undefined;
      if (!r) return;
      for (const k of ["open", "high", "low", "close"] as const) { const v = q[k][i]; if (typeof v === "number") q[k][i] = Math.min(r[1], Math.max(r[0], v)); }
    });
    const report = (JSON.parse(await bars.clone().text()) as { verification?: unknown }).verification;
    return new Response(JSON.stringify({ verification: report, chart: { result: [fine] } }), { status: 200, headers: bars.headers });
  } catch {
    return bars;
  }
}

async function fetchYahooChart(symbol: string, range: string, fresh = false): Promise<Response> {
    const query = RANGE_QUERY[range] ?? `range=${range}&interval=1m&includePrePost=true`;
    try {
      const interval = new URLSearchParams(query).get("interval") ?? "1m";
      const checked = await verifiedYahooChart(symbol, query, interval, fresh);
      {
        const elly = range.startsWith("elly");
        const potter = range.startsWith("potter") || range.startsWith("matty") || range.startsWith("zones") || elly;
        // The EllyD feeds are live, so only its daily bars are kept for long.
        const keep = potter && (!elly || range === "elly-d" || range === "elly-h" || range === "elly-15");
        const full = JSON.stringify({ ...(checked.json as object), verification: checked.verification });
        const body = potter ? slimChart(full, elly) : full;
        return new Response(body, {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": checked.verification.status === "stale" ? "no-store" : keep ? `public, max-age=${Math.floor(marketHistoryTtl() / 1000)}` : "public, max-age=10",
            "X-Candle-Verification": checked.verification.status,
            ...CORS_HEADERS,
          },
        });
      }
    } catch (err) {
      // A ticker the source no longer trades is a plain answer the pages name, not an outage to retry.
      if (err instanceof NoSourceAtYahoo) return Response.json({ error: err.message, symbol, noSource: true, lastTrade: err.lastTrade }, { status: 404, headers: { "Cache-Control": "public, max-age=3600", ...CORS_HEADERS } });
      return Response.json({ error: err instanceof Error ? err.message : "Candle verification failed", symbol }, { status: 502, headers: CORS_HEADERS });
    }
}

/** The newest traded price of up to TICK_SYMBOLS tickers in one small Yahoo reply ({ ticks: { SPY: { p, t } } }).
 *  Charts fold it into the candle that is still forming between their full pulls; it is never kept. */
const TICK_SYMBOLS = 20;
async function latestTicks(symbols: string[]): Promise<Response> {
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...CORS_HEADERS };
  for (const host of ["query1", "query2"]) {
    try {
      const resp = await fetch(`https://${host}.finance.yahoo.com/v8/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=1d&interval=1d&_=${Date.now()}`, { headers: YAHOO_HEADERS, cache: "no-store", signal: AbortSignal.timeout(4000) });
      if (!resp.ok) continue;
      const json = (await resp.json()) as Record<string, { timestamp?: unknown[]; close?: unknown[] } | undefined>;
      const ticks: Record<string, { p: number; t: number }> = {};
      for (const sym of symbols) {
        const row = json[sym], p = row?.close?.at(-1), t = row?.timestamp?.at(-1);
        if (typeof p === "number" && typeof t === "number" && Number.isFinite(p) && p > 0 && Number.isFinite(t)) ticks[sym] = { p, t };
      }
      return new Response(JSON.stringify({ ticks }), { headers });
    } catch { /* try the other host */ }
  }
  return Response.json({ error: "Prices unavailable." }, { status: 502, headers: CORS_HEADERS });
}

export const Route = createFileRoute("/api/public/yahoo")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS_HEADERS }),
      GET: async ({ request }) => {
        const url = new URL(request.url);
        // Batch form for the scanners: ?symbols=A,B&ranges=potter-h,potter-mo answers every feed in one
        // response ({ feeds: { A: { "potter-h": chart | null } } }). History feeds only.
        const fresh = url.searchParams.get("fresh") === "1";
        const tickList = url.searchParams.get("ticks");
        if (tickList != null) {
          const symbols = [...new Set(tickList.toUpperCase().split(",").map((x) => x.trim()).filter(Boolean))];
          if (!symbols.length || symbols.length > TICK_SYMBOLS || !symbols.every((x) => ALLOWED_SYMBOLS.has(x) || customMarketSymbol.safeParse(x).success)) {
            return Response.json({ error: "Invalid request." }, { status: 400, headers: CORS_HEADERS });
          }
          return latestTicks(symbols);
        }
        const many = url.searchParams.get("symbols");
        if (many != null) {
          const symbols = [...new Set(many.toUpperCase().split(",").map((x) => x.trim()).filter(Boolean))];
          const ranges = [...new Set((url.searchParams.get("ranges") ?? "").split(",").filter(Boolean))];
          if (!symbols.length || symbols.length > BATCH_SYMBOLS || !ranges.length || ranges.length > BATCH_RANGES
            || !symbols.every((x) => ALLOWED_SYMBOLS.has(x) || customMarketSymbol.safeParse(x).success) || !ranges.every((r) => SLOW_RANGES.has(r))) {
            return Response.json({ error: "Invalid request." }, { status: 400, headers: CORS_HEADERS });
          }
          const parts: string[] = [];
          let cursor = 0;
          // Each check fetches two hosts; three workers stay within six outbound connections.
          await Promise.all(Array.from({ length: Math.min(ranges.includes("zones-15") ? 1 : 3, symbols.length) }, async () => {
            while (cursor < symbols.length) {
              const sym = symbols[cursor++]!;
              const charts: string[] = [];
              for (const r of ranges) {
                try { const resp = await cachedChart(sym, r, fresh); charts.push(`${JSON.stringify(r)}:${resp.ok || resp.status === 404 ? await resp.text() : "null"}`); } catch { charts.push(`${JSON.stringify(r)}:null`); }
              }
              parts.push(`${JSON.stringify(sym)}:{${charts.join(",")}}`);
            }
          }));
          return new Response(`{"feeds":{${parts.join(",")}}}`, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60", ...CORS_HEADERS } });
        }
        const raw = (url.searchParams.get("symbol") ?? "").trim().toUpperCase();
        const isCustom = url.searchParams.get("custom") === "1" && customMarketSymbol.safeParse(raw).success;
        if (!ALLOWED_SYMBOLS.has(raw) && !isCustom) {
          return Response.json(
            { error: "Invalid symbol." },
            { status: 400, headers: CORS_HEADERS },
          );
        }
        const rangeParam = url.searchParams.get("range") ?? "5d";
        const range = ALLOWED_RANGES.has(rangeParam) ? rangeParam : "5d";
        return cachedChart(raw, range, fresh);
      },
    },
  },
});