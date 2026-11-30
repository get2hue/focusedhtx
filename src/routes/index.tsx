import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { TradingChart } from "@/components/TradingChart";
import { getQqqDataset, type ChartTimeframe } from "@/lib/qqq-data";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "QQQ Intraday Charts — 15m Breaks & 2m Entries" },
      {
        name: "description",
        content: "TradingView-style QQQ 15-minute breaks and 2-minute entries candlestick charts with tight auto-scaling, EMAs, session shading, and PMH/PML/PDH/PDL levels.",
      },
      { property: "og:title", content: "QQQ Intraday Charts — 15m Breaks & 2m Entries" },
      {
        property: "og:description",
        content: "TradingView-style QQQ 15-minute breaks and 2-minute entries candlestick charts with tight auto-scaling, EMAs, session shading, and PMH/PML/PDH/PDL levels.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const [timeframe, setTimeframe] = useState<ChartTimeframe>("15m");
  const dataset = getQqqDataset(timeframe);
  const latest = dataset.candles[dataset.candles.length - 1];

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
        <div className="flex items-center gap-3">
          <h1 className="font-mono text-sm font-semibold tracking-tight text-foreground">QQQ</h1>
          <div className="inline-flex rounded-md border border-border bg-muted p-0.5" role="tablist" aria-label="Chart timeframe">
            <button
              type="button"
              role="tab"
              aria-selected={timeframe === "15m"}
              onClick={() => setTimeframe("15m")}
              className={`rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                timeframe === "15m"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              15m Breaks
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={timeframe === "2m"}
              onClick={() => setTimeframe("2m")}
              className={`rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                timeframe === "2m"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              2m Entries
            </button>
          </div>
          {latest && (
            <span className="font-mono text-xs font-semibold tabular-nums text-candle-up">
              {latest.close.toFixed(2)}
            </span>
          )}
        </div>

        <div className="hidden items-center gap-3 font-mono text-[11px] tabular-nums md:flex">
          <span className="text-level-pm">PMH {dataset.pmh.toFixed(2)}</span>
          <span className="text-level-pm">PML {dataset.pml.toFixed(2)}</span>
          <span className="text-level-pd">PDH {dataset.pdh.toFixed(2)}</span>
          <span className="text-level-pd">PDL {dataset.pdl.toFixed(2)}</span>
        </div>
      </header>

      <main className="min-h-0 flex-1">
        <TradingChart dataset={dataset} />
      </main>
    </div>
  );
}
