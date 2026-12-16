// Session log: what each page showed live against what its rules fired that day, so missed entries can be counted.
// Reads only: nothing here changes an entry, an alert or a signal.
import { etOffsetSec } from "@/lib/potter/engine";

/** Pages whose entries are kept in the shared log (EllyD keeps its own, richer lane record). */
export type LogPage = "focused" | "potter" | "matty";
export type ReviewPage = LogPage | "ellyd";
export const REVIEW_PAGES: readonly ReviewPage[] = ["focused", "ellyd", "potter", "matty"];
export const PAGE_NAME: Record<ReviewPage, string> = { focused: "Focused", ellyd: "EllyD", potter: "Potter", matty: "Matty" };
export type Dir = "LONG" | "SHORT";
export type Result = "WIN" | "LOSS" | "OPEN";
/** CALLED = shown within the page's time allowance; LATE = shown after it; MISSED = fired while the page was open and never shown in time;
 *  AWAY = the page was closed when it fired; UNCONFIRMED = alerted live but the finished candles no longer give that entry;
 *  SEEN (EllyD only) = listed in a waiting lane but its entry was never called. */
export type Verdict = "CALLED" | "LATE" | "MISSED" | "AWAY" | "UNCONFIRMED" | "SEEN";
export type Span = { from: number; to: number };

export const SESSION_CONFIG = {
  /** Minutes after an entry fires within which showing it counts as called in time. Focused alerts for 5 minutes; Potter and Matty rescan every 10 and 15-minute candles decide Matty's entries. */
  calledMin: { focused: 5, potter: 12, matty: 16 } as Record<LogPage, number>,
  /** Shown later than this many minutes after it fired, an entry counts as missed rather than late. */
  lateMin: 45,
  /** The page counts as open for an entry when it was open within this many minutes after it fired. */
  watchMin: 10,
  beatSec: 60, gapSec: 180,
  /** Sessions the review looks back over. */
  days: 10,
  /** Patterns: the fewest entries a group needs, the share that makes it a finding, and how far above the page's own rate it must sit. */
  minGroup: 4, minDecided: 5, missShare: 0.4, lossShare: 0.6, overPage: 0.15,
  /** A page's average delay (minutes) from fired to shown that is worth a finding. */
  slowMin: { focused: 2, ellyd: 5, potter: 6, matty: 8 } as Record<ReviewPage, number>,
  unconfirmedMin: 3, awayShare: 0.4,
} as const;

/** The New York calendar day (YYYY-MM-DD) of a moment. */
export function etDayOf(t: number): string {
  return new Date((t + etOffsetSec(t)) * 1000).toISOString().slice(0, 10);
}
/** The moment (epoch seconds) of `minute` minutes after midnight, New York, on a day. */
export function etMoment(day: string, minute: number): number {
  const noon = Date.parse(`${day}T12:00:00Z`) / 1000, off = etOffsetSec(noon);
  return Date.parse(`${day}T00:00:00Z`) / 1000 + minute * 60 - off;
}
/** The newest weekday session at or before `now`: its day, whether it is trading now and whether it has closed. */
export function sessionAt(now: number): { day: string; open: boolean; closed: boolean } {
  let t = now;
  for (let i = 0; i < 8; i++) {
    const day = etDayOf(t), dow = new Date(`${day}T12:00:00Z`).getUTCDay();
    const start = etMoment(day, 570), end = etMoment(day, 960);
    if (dow >= 1 && dow <= 5 && now >= start) return { day, open: now < end, closed: now >= end };
    t = etMoment(day, 0) - 3600;
  }
  return { day: etDayOf(now), open: false, closed: false };
}

/** Was the page open when this entry fired (or within the first minutes after it)? */
export const watching = (firedAt: number, spans: readonly Span[]) => spans.some((s) => s.from <= firedAt + SESSION_CONFIG.watchMin * 60 && s.to >= firedAt);

/** The open page reports in: the running stretch is extended, or a new one starts after a silence. */
export function beat(spans: readonly Span[], now: number): Span[] {
  const last = spans.at(-1);
  if (last && now - last.to <= SESSION_CONFIG.gapSec) return [...spans.slice(0, -1), { from: last.from, to: Math.max(last.to, now) }];
  return [...spans, { from: now, to: now }];
}

export type Judged = { verdict: Exclude<Verdict, "UNCONFIRMED" | "SEEN">; delayMin: number | null };
/** How one fired entry was handled live: `shownAt` is the first time the page showed it while the market traded (null = never). */
export function judge(page: LogPage, firedAt: number, shownAt: number | null, spans: readonly Span[]): Judged {
  if (shownAt != null) {
    const delayMin = Math.max(0, Math.round(((shownAt - firedAt) / 60) * 10) / 10);
    if (delayMin <= SESSION_CONFIG.calledMin[page]) return { verdict: "CALLED", delayMin };
    if (!watching(firedAt, spans)) return { verdict: "AWAY", delayMin: null };
    return { verdict: delayMin <= SESSION_CONFIG.lateMin ? "LATE" : "MISSED", delayMin };
  }
  return { verdict: watching(firedAt, spans) ? "MISSED" : "AWAY", delayMin: null };
}

/** An entry the rules fired, as a page reports it. `key` names it within its page and day. */
export type Fired = {
  key: string; symbol: string; dir: Dir; setup: string; tf: string; firedAt: number;
  entry: number | null; stop: number | null; target: number | null;
  result?: Result; bestPct?: number | null;
};

type OBar = { t: number; h: number; l: number; c: number };
/** How an entry went on the candles that started at or after it: Target reached on a wick, stopped on a close through the stop, else open.
 *  `bestPct` is the furthest the price went the entry's way, percent. */
export function outcomeOf(bars: readonly OBar[], f: Pick<Fired, "dir" | "firedAt" | "entry" | "stop" | "target">, until = Infinity): { result: Result; bestPct: number | null } {
  if (f.entry == null || !(f.entry > 0)) return { result: "OPEN", bestPct: null };
  const sign = f.dir === "LONG" ? 1 : -1;
  let best = 0, result: Result = "OPEN";
  for (const b of bars) {
    if (b.t < f.firedAt || b.t >= until) continue;
    best = Math.max(best, sign * ((f.dir === "LONG" ? b.h : b.l) - f.entry));
    if (f.target != null && (f.dir === "LONG" ? b.h >= f.target : b.l <= f.target)) { result = "WIN"; break; }
    if (f.stop != null && (f.dir === "LONG" ? b.c < f.stop : b.c > f.stop)) { result = "LOSS"; break; }
  }
  return { result, bestPct: Math.round((best / f.entry) * 10000) / 100 };
}

export type LiveSeen = { key: string; symbol: string; dir: Dir; setup: string; tf: string; shownAt: number | null; firedAt: number | null; entry: number | null; stop: number | null; target: number | null };
export type Scored = Fired & { shownAt: number | null; verdict: Verdict; delayMin: number | null; result: Result; bestPct: number | null };
/** End of session: the replayed entries (`truth`) are matched with what the page showed live.
 *  A live alert the replay does not give is UNCONFIRMED; `carried` keys fired on an earlier day and are dropped. */
export function scoreSession(page: LogPage, truth: readonly Fired[], live: readonly LiveSeen[], spans: readonly Span[], carried: ReadonlySet<string> = new Set()): { rows: Scored[]; drop: string[] } {
  const seen = new Map(live.map((l) => [l.key, l]));
  const rows: Scored[] = truth.map((f) => {
    const j = judge(page, f.firedAt, seen.get(f.key)?.shownAt ?? null, spans);
    return { ...f, shownAt: seen.get(f.key)?.shownAt ?? null, verdict: j.verdict, delayMin: j.delayMin, result: f.result ?? "OPEN", bestPct: f.bestPct ?? null };
  });
  const known = new Set(truth.map((f) => f.key)), drop: string[] = [];
  for (const l of live) {
    if (known.has(l.key)) continue;
    if (carried.has(l.key) || l.shownAt == null) { drop.push(l.key); continue; }
    rows.push({ key: l.key, symbol: l.symbol, dir: l.dir, setup: l.setup, tf: l.tf, firedAt: l.firedAt ?? l.shownAt, entry: l.entry, stop: l.stop, target: l.target, shownAt: l.shownAt, verdict: "UNCONFIRMED", delayMin: null, result: "OPEN", bestPct: null });
  }
  return { rows, drop };
}
