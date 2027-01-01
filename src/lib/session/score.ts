// End-of-session scoring for Potter and Matty: download the day's candles, replay the rules, match with what was shown live, save.
import { loadDaily, loadFiveMinute as loadMattyFive, loadHourly as loadMattyHourly, preloadFiveMinute, preloadScan } from "@/lib/matty/data";
import { BATCH, loadHourly, loadStockInputs, preloadStockInputs } from "@/lib/potter/data";
import { aggregate, regimeOf, type Bar, type Regime } from "@/lib/potter/engine";
import { etMoment, outcomeOf, scoreSession, type Fired } from "./log";
import { replayMatty, replayPotter } from "./replay";
import { iso, loadDay, loadOpen, saveEntries, saveScored } from "./store";

const breathe = () => new Promise<void>((r) => window.setTimeout(r, 0));
export type Progress = (done: number, total: number) => void;
export type ScoreResult = { entries: number; failed: number };

/** Brings earlier, still open entries up to date from the hourly candles already downloaded. */
async function refreshOpen(page: "potter" | "matty", day: string, bars: Map<string, Bar[]>): Promise<void> {
  const open = await loadOpen(page, day), byDay = new Map<string, { key: string; symbol: string; dir: "LONG" | "SHORT"; setup: string; tf: string; result: "WIN" | "LOSS" | "OPEN"; best_pct: number | null }[]>();
  for (const r of open) {
    const feed = bars.get(r.symbol);
    if (!feed || r.firedAt == null) continue;
    const o = outcomeOf(feed, { dir: r.dir, firedAt: r.firedAt, entry: r.entry, stop: r.stop, target: r.target });
    byDay.set(r.day, [...(byDay.get(r.day) ?? []), { key: r.key, symbol: r.symbol, dir: r.dir, setup: r.setup, tf: r.tf, result: o.result, best_pct: o.bestPct }]);
  }
  for (const [d, rows] of byDay) await saveEntries(page, d, rows);
}

export async function scorePotter(day: string, list: readonly string[], progress: Progress): Promise<ScoreResult> {
  const now = Math.floor(Date.now() / 1000);
  let regime: Regime = "Range";
  try {
    const [spy, qqq] = await Promise.all([loadHourly("SPY"), loadHourly("QQQ")]);
    // The market's state as it stood on the replayed day, not today's.
    const asOf = Math.min(now, etMoment(day, 960));
    const a = regimeOf(aggregate(spy, "24H").filter((b) => b.end <= asOf)), b = regimeOf(aggregate(qqq, "24H").filter((x) => x.end <= asOf));
    regime = a === b ? a : "Range";
  } catch { /* regime stays Range */ }
  const truth: Fired[] = [], feeds = new Map<string, Bar[]>(), retry: string[] = [];
  let failed = 0, done = 0;
  for (let i = 0; i < list.length; i += BATCH) {
    const chunk = list.slice(i, i + BATCH);
    await preloadStockInputs(chunk);
    for (const sym of chunk) {
      try {
        const { hourly, fine, monthly } = await loadStockInputs(sym);
        feeds.set(sym, hourly);
        truth.push(...replayPotter(sym, hourly, fine, monthly, day, regime, now));
      } catch { retry.push(sym); }
      progress(++done, list.length);
      await breathe();
    }
  }
  // A ticker whose prices did not load gets one more try before it is counted as failed.
  for (const sym of retry) {
    try {
      const { hourly, fine, monthly } = await loadStockInputs(sym);
      feeds.set(sym, hourly);
      truth.push(...replayPotter(sym, hourly, fine, monthly, day, regime, now));
    } catch { failed += 1; }
    await breathe();
  }
  const log = await loadDay("potter", day);
  const { rows, drop } = scoreSession("potter", truth, [...log.rows.values()], log.spans);
  await saveScored("potter", day, rows, drop);
  await refreshOpen("potter", day, feeds).catch((e: unknown) => console.error("Session review: could not update earlier Potter entries", e));
  return { entries: rows.length, failed };
}

export async function scoreMatty(day: string, list: readonly string[], progress: Progress): Promise<ScoreResult> {
  const now = Math.floor(Date.now() / 1000);
  const truth: Fired[] = [], carried = new Set<string>(), feeds = new Map<string, Bar[]>();
  let failed = 0, done = 0;
  for (let i = 0; i < list.length; i += BATCH) {
    const chunk = list.slice(i, i + BATCH);
    await preloadScan(chunk);
    const first = new Map<string, { daily: Bar[]; hourly: Bar[]; r: ReturnType<typeof replayMatty> }>();
    for (const sym of chunk) {
      try {
        const [daily, hourly] = await Promise.all([loadDaily(sym), loadMattyHourly(sym)]);
        feeds.set(sym, hourly);
        first.set(sym, { daily, hourly, r: replayMatty(sym, daily, hourly, [], day, now) });
      } catch { failed += 1; }
      await breathe();
    }
    // The stocks that came near a level or gapped get their 5-minute candles, as on the page, and are replayed every 15 minutes.
    const intraday = chunk.filter((sym) => first.get(sym)?.r.wantsFiveMinute);
    if (intraday.length) await preloadFiveMinute(intraday);
    for (const sym of chunk) {
      const f = first.get(sym);
      if (f) {
        let r = f.r;
        if (r.wantsFiveMinute) { try { r = replayMatty(sym, f.daily, f.hourly, await loadMattyFive(sym), day, now); } catch { /* keep the hourly replay */ } await breathe(); }
        truth.push(...r.fired);
        for (const k of r.carried) carried.add(k);
      }
      progress(++done, list.length);
    }
  }
  const log = await loadDay("matty", day);
  const { rows, drop } = scoreSession("matty", truth, [...log.rows.values()], log.spans, carried);
  await saveScored("matty", day, rows, drop);
  await refreshOpen("matty", day, feeds).catch((e: unknown) => console.error("Session review: could not update earlier Matty entries", e));
  return { entries: rows.length, failed };
}
export { iso };
