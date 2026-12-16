// End-of-session replay: the Potter and Matty rules are run again at each candle close of a finished day,
// on the candles that existed at that moment, to list every entry they fired. Nothing here changes a signal.
import { MATTY_CONFIG } from "@/lib/matty/config";
import { atr, scanTicker as scanMatty, toDaily } from "@/lib/matty/engine";
import { needsFiveMinute } from "@/lib/matty/intraday";
import { HOURLY_TFS, scanTicker as scanPotter, TF_NAME, type Bar, type Regime, type Signal as PotterSignal, type Tf } from "@/lib/potter/engine";
import { TF_NAME as MATTY_TF, type Signal as MattySignal } from "@/lib/matty/engine";
import { etDayOf, etMoment, outcomeOf, type Fired } from "./log";

/** The timeframes the Potter page scans. */
export const POTTER_SCAN_TFS: Tf[] = ["M", ...HOURLY_TFS, "30m"];
export const potterKey = (s: Pick<PotterSignal, "ticker" | "tf" | "dir" | "setup">) => `${s.ticker}|${s.tf}|${s.dir}|${s.setup}`;
export const mattyKey = (s: Pick<MattySignal, "ticker" | "tf" | "side" | "setup">) => `${s.ticker}|${s.setup}|${s.tf}|${s.side}`;

/** Candle closes of a regular session every `stepMin` minutes, the first at `first` (minutes after midnight, New York; by default one step after the open), the 16:00 close last. */
export function sessionCloses(day: string, stepMin: number, first = 570 + stepMin): number[] {
  const out: number[] = [];
  for (let m = first; m < 960; m += stepMin) out.push(etMoment(day, m));
  out.push(etMoment(day, 960));
  return out;
}

/** A Potter entry as the session log keeps it. */
export function potterFired(s: PotterSignal): Fired | null {
  if (s.status !== "TRIGGERED" || s.firedAt == null) return null;
  return { key: potterKey(s), symbol: s.ticker, dir: s.dir === "Long" ? "LONG" : "SHORT", setup: s.setup, tf: TF_NAME[s.tf], firedAt: s.firedAt, entry: s.trigger, stop: s.stop, target: s.targets[0]?.price ?? null };
}
/** A Matty entry as the session log keeps it; Matty signals carry no time, so the caller supplies when it was first fired. */
export function mattyFired(s: MattySignal, firedAt: number): Fired | null {
  if (s.status !== "TRIGGERED") return null;
  return { key: mattyKey(s), symbol: s.ticker, dir: s.side === "Calls" ? "LONG" : "SHORT", setup: s.setup, tf: MATTY_TF[s.tf], firedAt, entry: s.trigger, stop: s.stop, target: s.t1 };
}

/** Every Potter entry fired on `day`: the scan is repeated at each hourly close with the candles known then. */
export function replayPotter(symbol: string, hourly: readonly Bar[], fine: readonly Bar[], monthly: Bar[], day: string, regime: Regime, now: number): Fired[] {
  const found = new Map<string, Fired>();
  // Potter's 1H candles close on the hour (10:00 … 16:00 New York).
  for (const step of sessionCloses(day, 60, 600)) {
    if (step > now) break;
    const res = scanPotter(symbol, hourly.filter((b) => b.t < step), fine.filter((b) => b.t < step), step, regime, undefined, POTTER_SCAN_TFS, monthly);
    for (const s of res.signals) {
      const f = potterFired(s);
      if (f && etDayOf(f.firedAt) === day && !found.has(f.key)) found.set(f.key, f);
    }
  }
  const close = etMoment(day, 960);
  return [...found.values()].map((f) => ({ ...f, ...outcomeOf(fine.length ? fine : hourly, f, close) }));
}

/** Every Matty entry first fired on `day`. Entries already fired before the open are returned as `carried`.
 *  With 5-minute candles the scan is repeated every 15 minutes, otherwise at each hourly close. */
export function replayMatty(symbol: string, daily: readonly Bar[], hourly: readonly Bar[], m5: readonly Bar[], day: string, now: number): { fired: Fired[]; carried: string[]; wantsFiveMinute: boolean } {
  const before = daily.filter((b) => etDayOf(b.t) < day);
  const open = etMoment(day, 570), close = etMoment(day, 960);
  const at = (step: number) => {
    const h = hourly.filter((b) => b.t < step), m = m5.filter((b) => b.t + 300 <= step);
    const last = m.at(-1) ?? hourly.filter((b) => Math.min(b.t + 3600, close) <= step).at(-1);
    return scanMatty(symbol, before, h, m, step, MATTY_CONFIG, last?.c);
  };
  const carried = at(open).signals.filter((s) => s.status === "TRIGGERED").map(mattyKey), old = new Set(carried);
  const found = new Map<string, Fired>(), dayAtr = atr(toDaily(before), MATTY_CONFIG.atrPeriod);
  let wantsFiveMinute = false;
  for (const step of sessionCloses(day, m5.length ? 15 : 60)) {
    if (step > now) break;
    const res = at(step);
    if (!m5.length && needsFiveMinute(res, dayAtr)) wantsFiveMinute = true;
    for (const s of res.signals) {
      const f = mattyFired(s, step);
      if (f && !old.has(f.key) && !found.has(f.key)) found.set(f.key, f);
    }
  }
  const bars = m5.length ? m5 : hourly;
  return { fired: [...found.values()].map((f) => ({ ...f, ...outcomeOf(bars, f, close) })), carried, wantsFiveMinute };
}
