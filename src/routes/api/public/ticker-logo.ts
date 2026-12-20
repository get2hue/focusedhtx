import { createFileRoute } from "@tanstack/react-router";
import { customMarketSymbol } from "@/lib/market-symbol";
import { yahooLogoFromPage } from "@/lib/yahoo-logo";

// Public company imagery only; no account data, arbitrary hosts or private credentials.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };
export const Route = createFileRoute("/api/public/ticker-logo")({
  server: {
    handlers: {
      OPTIONS: () => new Response(null, { status: 204, headers: cors }),
      GET: async ({ request }) => {
        const parsed = customMarketSymbol.safeParse(new URL(request.url).searchParams.get("symbol"));
        if (!parsed.success) return Response.json({ logo: null }, { status: 400, headers: cors });
        try {
          const response = await fetch(`https://finance.yahoo.com/quote/${encodeURIComponent(parsed.data)}/`, {
            headers: { "User-Agent": "Mozilla/5.0", Accept: "text/html" },
            signal: AbortSignal.timeout(8000),
          });
          if (!response.ok || !response.body) throw new Error("Logo page unavailable");
          // Bound each download; do not retain quote pages in worker memory.
          const reader = response.body.getReader(), decoder = new TextDecoder();
          let html = "", bytes = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > 2_000_000) { await reader.cancel(); throw new Error("Logo page too large"); }
            html += decoder.decode(value, { stream: true });
          }
          html += decoder.decode();
          const logo = yahooLogoFromPage(html, parsed.data);
          return Response.json({ logo }, { headers: { ...cors, "Cache-Control": `public, max-age=${logo ? 86400 : 3600}` } });
        } catch {
          return Response.json({ logo: null }, { headers: { ...cors, "Cache-Control": "public, max-age=300" } });
        }
      },
    },
  },
});