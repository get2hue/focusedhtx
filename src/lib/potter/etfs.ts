import { rankSignals, scanTicker, type Bar, type Regime, type ScanResult, type Tf } from "./engine";

export const POTTER_ETFS = ["SPY", "QQQ", "IWM"] as const;
export const ETF_TFS: readonly Tf[] = ["15m", "30m", "45m", "1H", "2H", "4H", "8H", "12H", "24H"];

/** Small candles must come from five-minute OHLC, never inflated half-hour candles. */
export function scanEtf(ticker: string, hourly: Bar[], five: Bar[], now: number, regime: Regime): ScanResult {
  return scanTicker(ticker, hourly, five, now, regime, undefined, five.length ? ETF_TFS : ETF_TFS.filter((t) => t !== "15m" && t !== "30m" && t !== "45m"));
}

export function leadingEtfs(results: ScanResult[], tfs: readonly Tf[] = ETF_TFS) {
  return results.map((r) => ({ ticker: r.summary.ticker, lead: rankSignals(r.signals.filter((s) => tfs.includes(s.tf)))[0] ?? null, result: r }))
    .sort((a, b) => {
      if (!a.lead) return b.lead ? 1 : POTTER_ETFS.indexOf(a.ticker as typeof POTTER_ETFS[number]) - POTTER_ETFS.indexOf(b.ticker as typeof POTTER_ETFS[number]);
      if (!b.lead) return -1;
      return rankSignals([a.lead, b.lead])[0] === a.lead ? -1 : 1;
    });
}
