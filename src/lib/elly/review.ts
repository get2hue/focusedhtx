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
};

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
  const all = [...firstEntries(analyze({ symbol, fiveMin: bars, daily, settings: DEFAULT_SETTINGS }), false), ...firstEntries(analyze({ symbol, fiveMin: bars, daily, settings: EARLY_SETTINGS }), true)];
  return (["LONG", "SHORT"] as const).flatMap((dir) => {
    const mine = all.filter((x) => x.dir === dir).sort((a, b) => a.at - b.at || Number(a.early) - Number(b.early))[0];
    if (!mine) return [];
    const after = session.filter((b) => b.t >= mine.at), sign = dir === "LONG" ? 1 : -1;
    const best = after.reduce((m, b) => (dir === "LONG" ? Math.max(m, b.h) : Math.min(m, b.l)), mine.entry);
    return [{ symbol, ...mine, best, bestPct: (sign * (best - mine.entry) / mine.entry) * 100, close: last.c }];
  });
}
