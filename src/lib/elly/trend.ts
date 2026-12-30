// Trend read: how much of the day's context backs an entry or setup, from yesterday's bar, the gap and the morning's
// trading. Display and order only: it never fires, blocks or changes an engine signal, and it is a count of checks, not
// a prediction. Replay numbers sit beside `ELLY_CONFIG.trend` in `config.ts`.
import { ELLY_CONFIG as C } from "./config";
import { et, type Dir, type EBar } from "./engine";

export type TrendKey = "PD_CLOSE" | "GAP" | "VOLUME" | "DAY" | "VWAP";
/** `ok` null = not known yet (before the open, or too little history in the feed). */
export type TrendCheck = { key: TrendKey; label: string; ok: boolean | null; detail: string };
export type TrendGrade = "STRONG" | "GOOD" | "PLAIN" | "AGAINST";
export type TrendRead = { score: number; of: number; grade: TrendGrade; checks: TrendCheck[] };

const T = C.trend;
function atr(daily: readonly EBar[]): number | null {
  if (daily.length < T.atrDays + 1) return null;
  let sum = 0;
  for (let i = daily.length - T.atrDays; i < daily.length; i++) {
    const d = daily[i]!, p = daily[i - 1]!;
    sum += Math.max(d.h - d.l, Math.abs(d.h - p.c), Math.abs(d.l - p.c));
  }
  return sum / T.atrDays;
}

/** The read of one ticker and side at `at` (seconds; default the newest bar). Null without yesterday's bar or any price today. */
export function trendRead(fiveMin: readonly EBar[], daily: readonly EBar[], dir: Dir, at: number = Infinity): TrendRead | null {
  let lastAt = -1;
  for (let i = fiveMin.length - 1; i >= 0; i--) { const b = fiveMin[i]!; if (b.t > at) continue; const m = et(b.t).min; if (m >= C.pmStart && m < C.close) { lastAt = i; break; } }
  const last = fiveMin[lastAt];
  if (!last) return null;
  const today = et(last.t).day, s = dir === "LONG" ? 1 : -1;
  const past = daily.filter((d) => et(d.t).day < today), prev = past.at(-1);
  if (!prev) return null;
  // Opening volume of each session in the feed, over the same minutes as today's so far (at most the first `volMin`).
  const until = Math.min(et(last.t).min + 5, C.open + T.volMin);
  const vol = new Map<string, number>();
  let open: number | null = null, pv = 0, v = 0, price = last.c;
  for (let i = 0; i <= lastAt; i++) {
    const b = fiveMin[i]!, e = et(b.t);
    if (e.min < C.open || e.min >= C.close) continue;
    if (e.min < until && b.v != null) vol.set(e.day, (vol.get(e.day) ?? 0) + b.v);
    if (e.day !== today) continue;
    open ??= b.o;
    if (b.v != null) { pv += ((b.h + b.l + b.c) / 3) * b.v; v += b.v; }
  }
  const range = prev.h - prev.l, clv = range > 0 ? (prev.c - prev.l) / range : 0.5, side = s > 0 ? clv : 1 - clv;
  const a = atr(past), ref = open ?? price, gap = a ? (s * (ref - prev.c)) / a : null;
  const earlier = [...vol].filter(([day]) => day !== today).map(([, x]) => x), mine = vol.get(today);
  const avg = earlier.length >= T.volDays ? earlier.reduce((x, y) => x + y, 0) / earlier.length : null;
  const rvol = open != null && mine != null && avg ? mine / avg : null, vwap = v > 0 ? pv / v : null;
  const way = dir === "LONG" ? "up" : "down";
  const checks: TrendCheck[] = [
    { key: "PD_CLOSE", label: `Yesterday closed near its ${dir === "LONG" ? "high" : "low"}`, ok: side >= T.closeShare, detail: `closed ${Math.round(clv * 100)}% up its range` },
    { key: "GAP", label: `Gapped ${way}`, ok: gap == null ? null : gap >= T.gapAtr, detail: gap == null ? "not enough daily history" : `${(s * gap).toFixed(2)} of a normal day's range` },
    { key: "VOLUME", label: "Heavy opening volume", ok: rvol == null ? null : rvol >= T.rvol, detail: rvol == null ? (open == null ? "after the open" : "not enough history") : `${rvol.toFixed(1)}x its usual` },
    { key: "DAY", label: `Trading ${way} on the day`, ok: open == null ? null : s * (price - open) >= 0, detail: open == null ? "after the open" : `open ${open.toFixed(2)}` },
    { key: "VWAP", label: `${dir === "LONG" ? "Above" : "Below"} VWAP`, ok: open == null || vwap == null ? null : s * (price - vwap) > 0, detail: vwap == null || open == null ? "after the open" : `VWAP ${vwap.toFixed(2)}` },
  ];
  const score = checks.filter((c) => c.ok).length, against = checks.some((c) => (c.key === "DAY" || c.key === "VWAP") && c.ok === false);
  return { score, of: checks.length, grade: against ? "AGAINST" : score >= T.strong ? "STRONG" : score >= T.good ? "GOOD" : "PLAIN", checks };
}

const ORDER: Record<TrendGrade, number> = { STRONG: 0, GOOD: 1, PLAIN: 2, AGAINST: 3 };
/** Best-backed first; rows with the same grade keep the order they came in. */
export function byTrend<T>(rows: readonly T[], read: (row: T) => TrendRead | null): T[] {
  const rank = (r: T) => { const t = read(r); return t ? ORDER[t.grade] : ORDER.PLAIN; };
  return rows.map((row, i) => ({ row, i, k: rank(row) })).sort((x, y) => x.k - y.k || x.i - y.i).map((x) => x.row);
}
