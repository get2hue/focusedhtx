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
 *  AWAY = not being watched when it fired: the page was closed, or (Focused) the ticker was not on the open tab; UNCONFIRMED = alerted live but the finished candles no longer give that entry;
 *  SEEN (EllyD only) = listed in a waiting lane but its entry was never called. */
export type Verdict = "CALLED" | "LATE" | "MISSED" | "AWAY" | "UNCONFIRMED" | "SEEN";
export type Span = { from: number; to: number };

export const SESSION_CONFIG = {
  /** Minutes after an entry fires within which showing it counts as called in time. Focused alerts for 5 minutes; Potter and Matty rescan every 10 and 15-minute candles decide Matty's entries. */
  calledMin: { focused: 5, potter: 12, matty: 16 } as Record<LogPage, number>,
  /** Shown later than this many minutes after it fired, an entry counts as missed rather than late. */
  lateMin: 45,
  /** The longest a ticker on Focused's open tab waits for fresh prices: whole lists are pulled at each 15-minute close. */
  focusedPullMin: 15,
  /** The page counts as open for an entry when it was open within this many minutes after it fired. */
  watchMin: 10,
  beatSec: 60, gapSec: 180,
  /** Sessions the review looks back over. */
  days: 10,
  /** Patterns: the fewest entries a group needs, the share that makes it a finding, and how far above the page's own rate it must sit. */
  minGroup: 4, minDecided: 5, missShare: 0.4, lossShare: 0.6, overPage: 0.15,
  /** The share reaching target that makes a group worth leaning on. */
  winShare: 0.7,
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
const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
/** The n-th (or, with n = -1, the last) given weekday of a month, as a day of the month. */
function nthWeekday(y: number, m: number, dow: number, n: number): number {
  if (n > 0) { const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); return 1 + ((dow - first + 7) % 7) + (n - 1) * 7; }
  const last = new Date(Date.UTC(y, m, 0)), back = (last.getUTCDay() - dow + 7) % 7;
  return last.getUTCDate() - back;
}
/** A fixed-date holiday as the exchange keeps it: Friday when it falls on a Saturday, Monday on a Sunday. */
function observed(y: number, m: number, d: number): string {
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(), t = Date.UTC(y, m - 1, d) + (dow === 6 ? -1 : dow === 0 ? 1 : 0) * 86400_000;
  return new Date(t).toISOString().slice(0, 10);
}
/** The days of a year the US stock market is shut: there is no session to review on them. */
export function marketHolidays(y: number): Set<string> {
  // Easter Sunday (Gregorian), for Good Friday two days before it.
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, mm = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * mm + 114) / 31), day = ((h + l - 7 * mm + 114) % 31) + 1;
  const goodFriday = new Date(Date.UTC(y, month - 1, day) - 2 * 86400_000).toISOString().slice(0, 10);
  const out = new Set([
    ymd(y, 1, nthWeekday(y, 1, 1, 3)), ymd(y, 2, nthWeekday(y, 2, 1, 3)), goodFriday, ymd(y, 5, nthWeekday(y, 5, 1, -1)),
    observed(y, 6, 19), observed(y, 7, 4), ymd(y, 9, nthWeekday(y, 9, 1, 1)), ymd(y, 11, nthWeekday(y, 11, 4, 4)), observed(y, 12, 25),
  ]);
  // New Year's Day on a Saturday is not made up on the Friday before.
  if (new Date(Date.UTC(y, 0, 1)).getUTCDay() !== 6) out.add(observed(y, 1, 1));
  return out;
}
export const isMarketHoliday = (day: string) => marketHolidays(Number(day.slice(0, 4))).has(day);

/** The newest trading session (a weekday that is not a market holiday) at or before `now`: its day, whether it is trading now and whether it has closed. */
export function sessionAt(now: number): { day: string; open: boolean; closed: boolean } {
  let t = now;
  for (let i = 0; i < 8; i++) {
    const day = etDayOf(t), dow = new Date(`${day}T12:00:00Z`).getUTCDay();
    const start = etMoment(day, 570), end = etMoment(day, 960);
    if (dow >= 1 && dow <= 5 && !isMarketHoliday(day) && now >= start) return { day, open: now < end, closed: now >= end };
    t = etMoment(day, 0) - 3600;
  }
  return { day: etDayOf(now), open: false, closed: false };
}

/** The newest `n` trading sessions at or before `now`, newest first: known from the calendar, so the review can list them before any record loads. */
export function recentSessions(now: number, n: number): string[] {
  const out = [sessionAt(now).day];
  while (out.length < n) {
    let t = etMoment(out.at(-1)!, 0) - 3600;
    for (let i = 0; i < 8; i++) {
      const day = etDayOf(t), dow = new Date(`${day}T12:00:00Z`).getUTCDay();
      if (dow >= 1 && dow <= 5 && !isMarketHoliday(day)) { out.push(day); break; }
      t = etMoment(day, 0) - 3600;
    }
  }
  return out;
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
/** How one fired entry was handled live: `shownAt` is the first time the page showed it while the market traded (null = never).
 *  `watchedFrom` (Focused) is when the ticker joined the open tab: an entry fired before that could not be shown, so it is not a miss. */
export function judge(page: LogPage, firedAt: number, shownAt: number | null, spans: readonly Span[], watchedFrom: number | null = null): Judged {
  if (watchedFrom != null && firedAt < watchedFrom) return { verdict: "AWAY", delayMin: null };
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

/** A stored verdict as the review reads it. Focused shows an entry the moment its ticker's prices arrive, and a ticker on the open tab
 *  is pulled at least at every 15-minute close; so an entry shown later than that, or never, was on a ticker outside the open tab
 *  (older records carry no `watchedFrom`): not watched, rather than late or missed. */
export function settled(page: ReviewPage, verdict: Verdict, delayMin: number | null): Verdict {
  return page === "focused" && (verdict === "MISSED" || verdict === "LATE") && (delayMin == null || delayMin > SESSION_CONFIG.focusedPullMin) ? "AWAY" : verdict;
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
