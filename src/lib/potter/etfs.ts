import { etMinuteOfDay, rankSignals, scanTicker, type Bar, type Regime, type ScanResult, type Tf } from "./engine";

export const POTTER_ETFS = ["SPY", "QQQ", "IWM"] as const;
export const ETF_TFS: readonly Tf[] = ["15m", "30m", "45m", "1H", "2H", "4H", "8H", "12H", "24H"];

export type EtfResult = ScanResult & { dayMove: number | null };

export function etfDayMove(bars: Bar[]): number | null {
  const session = bars.filter((b) => etMinuteOfDay(b.t) >= 570 && etMinuteOfDay(b.t) < 960);
  const last = session.at(-1);
  if (!last) return null;
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
  const day = date.format(new Date(last.t * 1000));
  const first = session.find((b) => date.format(new Date(b.t * 1000)) === day);
  return first && first.o > 0 ? (last.c / first.o - 1) * 100 : null;
}

/** Small candles must come from five-minute OHLC, never inflated half-hour candles. */
export function scanEtf(ticker: string, hourly: Bar[], five: Bar[], now: number, regime: Regime): EtfResult {
  const result = scanTicker(ticker, hourly, five, now, regime, undefined, five.length ? ETF_TFS : ETF_TFS.filter((t) => t !== "15m" && t !== "30m" && t !== "45m"));
  return { ...result, dayMove: etfDayMove(five.length ? five : hourly) };
}

export function leadingEtfs(results: EtfResult[], tfs: readonly Tf[] = ETF_TFS) {
  return results.map((r) => ({ ticker: r.summary.ticker, lead: rankSignals(r.signals.filter((s) => tfs.includes(s.tf)))[0] ?? null, result: r }))
    .sort((a, b) => {
      if (!a.lead) return b.lead ? 1 : POTTER_ETFS.indexOf(a.ticker as typeof POTTER_ETFS[number]) - POTTER_ETFS.indexOf(b.ticker as typeof POTTER_ETFS[number]);
      if (!b.lead) return -1;
      const state = { TRIGGERED: 0, READY: 1, WATCH: 2 };
      const readiness = state[a.lead.status] - state[b.lead.status];
      if (readiness) return readiness;
      const moveA = a.result.dayMove == null ? -Infinity : a.result.dayMove * (a.lead.dir === "Long" ? 1 : -1);
      const moveB = b.result.dayMove == null ? -Infinity : b.result.dayMove * (b.lead.dir === "Long" ? 1 : -1);
      if (moveA !== moveB) return moveB > moveA ? 1 : -1;
      return rankSignals([a.lead, b.lead])[0] === a.lead ? -1 : 1;
    });
}

/** Only actual signals populate the ETF timeframe strip; empty boxes are not active setups. */
export function activeEtfSignals(result?: ScanResult) {
  return ETF_TFS.flatMap((tf) => result?.signals.filter((s) => s.tf === tf) ?? []);
}
export const etfAboutToActivate = (signal: { status: string }) => signal.status === "READY";
