// Review of a finished session: the entries the rules fired that day, replayed from the same 5-minute bars
// with the same engine (core rules and the early pass). Display only; nothing is stored.
import { DEFAULT_SETTINGS, EARLY_SETTINGS, ELLY_CONFIG as C } from "./config";
import { analyze, et, type Analysis, type Dir, type EBar } from "./engine";

export type Caught = {
  symbol: string; dir: Dir; at: number; entry: number; stop: number; t1: number;
  /** Fired by the early pass (first level only) before the core rules had the setup. */
  early: boolean;
  /** T1 = Target 1 was reached; STOP = stopped out before it; OPEN = neither by the close. */
  result: "T1" | "STOP" | "OPEN";
  /** The furthest the price went the trade's way after the entry, and the day's last price. */
  best: number; bestPct: number; close: number;
  /** When the rules first saw the trend that way (the first level's break closed), and the day's move that way from the open to the close, percent. */
  brokeAt: number; dayPct: number;
};

/** When the rules first gave a ticker this side today: the 10-minute close that broke its first level. Read from the early pass. */
export const firstBreak = (a: Pick<Analysis, "alerts">, dir: Dir): number | null => a.alerts.find((x) => x.dir === dir)?.t ?? null;

/** Leaders first: the tickers that broke earliest and moved the most their way. Each row gets its place by break time and
 *  its place by move; the lowest sum leads, the bigger move settles a tie. Rows with no break time go last. Order only. */
export function leadRank<T>(rows: readonly T[], brokeAt: (row: T) => number | null, movePct: (row: T) => number): T[] {
  // Rows that tie share a place, so ten tickers breaking on the same candle are told apart by their move alone.
  const place = (sorted: T[], value: (row: T) => number) => {
    const out = new Map<T, number>();
    sorted.forEach((r, i) => { const prev = sorted[i - 1]; out.set(r, prev !== undefined && value(prev) === value(r) ? out.get(prev)! : i); });
    return out;
  };
  const time = (r: T) => brokeAt(r) ?? Infinity;
  const byTime = place([...rows].sort((a, b) => time(a) - time(b)), time);
  const byMove = place([...rows].sort((a, b) => movePct(b) - movePct(a)), movePct);
  const sum = (r: T) => (byTime.get(r) ?? 0) + (byMove.get(r) ?? 0);
  return [...rows].sort((a, b) => Number(brokeAt(a) == null) - Number(brokeAt(b) == null) || sum(a) - sum(b) || movePct(b) - movePct(a));
}

/** The newest finished regular session in these bars: today's is left out while it is still trading. */
export function reviewDay(bars: readonly EBar[], now: number): string | null {
  const today = et(now), live = today.dow >= 1 && today.dow <= 5 && today.min < C.close;
  let day: string | null = null;
  for (const b of bars) {
    const e = et(b.t);
    if (e.min < C.open || e.min >= C.close || (live && e.day === today.day)) continue;
    if (day == null || e.day > day) day = e.day;
  }
  return day;
}

function firstEntries(a: Analysis, early: boolean) {
  const seen = new Set<Dir>(), out: { dir: Dir; at: number; entry: number; stop: number; t1: number; early: boolean; result: Caught["result"] }[] = [];
  a.alerts.forEach((al, i) => {
    // Only the first entry of the day each way, as on the live lanes.
    if (al.kind !== "TRIGGER" || !al.plan || !al.dir || seen.has(al.dir)) return;
    seen.add(al.dir);
    let result: Caught["result"] = "OPEN";
    for (const later of a.alerts.slice(i + 1)) {
      if (later.kind === "TRIGGER") break;
      if (later.kind === "TARGET1") { result = "T1"; break; }
      if (later.kind === "STOPPED") { result = "STOP"; break; }
    }
    out.push({ dir: al.dir, at: al.t, entry: al.plan.entry, stop: al.plan.stop, t1: al.plan.t1, early, result });
  });
  return out;
}

/** What the rules caught on one ticker that day: per direction the earlier of the core entry and the early entry. */
export function caughtOf(symbol: string, fiveMin: readonly EBar[], daily: EBar[], day: string): Caught[] {
  const bars = fiveMin.filter((b) => et(b.t).day <= day);
  const session = bars.filter((b) => { const e = et(b.t); return e.day === day && e.min >= C.open && e.min < C.close; });
  const last = session.at(-1);
  if (!last) return [];
  const first = session[0]!, early = analyze({ symbol, fiveMin: bars, daily, settings: EARLY_SETTINGS });
  const all = [...firstEntries(analyze({ symbol, fiveMin: bars, daily, settings: DEFAULT_SETTINGS }), false), ...firstEntries(early, true)];
  return (["LONG", "SHORT"] as const).flatMap((dir) => {
    const mine = all.filter((x) => x.dir === dir).sort((a, b) => a.at - b.at || Number(a.early) - Number(b.early))[0];
    if (!mine) return [];
    const after = session.filter((b) => b.t >= mine.at), sign = dir === "LONG" ? 1 : -1;
    const best = after.reduce((m, b) => (dir === "LONG" ? Math.max(m, b.h) : Math.min(m, b.l)), mine.entry);
    return [{ symbol, ...mine, best, bestPct: (sign * (best - mine.entry) / mine.entry) * 100, close: last.c, brokeAt: firstBreak(early, dir) ?? mine.at, dayPct: (sign * (last.c - first.o) / first.o) * 100 }];
  });
}
