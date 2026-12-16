// Tracking: what the lanes showed live against what the rules fired that day, so missed entries can be counted.
// Reads only: it never changes a lane, an entry or a signal.
import { ELLY_CONFIG as C } from "./config";
import type { Dir } from "./engine";

/** Where a ticker was listed live: Enter now, Too late to chase, Get ready, Trend starting, or Trend starting with its early entry on. */
export type Lane = "ENTER" | "LATE" | "READY" | "START" | "START_ENTER";
export type Seen = { symbol: string; dir: Dir; lane: Lane; /** The entry's own time, for the two entry lanes. */ entryAt?: number };

/** The first time (epoch seconds) one ticker and side was listed in each lane on a day. */
export type Track = {
  readyAt?: number | null; startAt?: number | null; lateAt?: number | null;
  /** The first live entry call, the lane that made it and the time of the entry it showed. */
  calledAt?: number | null; calledLane?: "ENTER" | "START" | null; calledEntryAt?: number | null;
};
export type Span = { from: number; to: number };

/** CALLED = the entry was called live; LATE = only a later entry was called, or it was listed as too late to chase;
 *  SEEN = listed in Get ready or Trend starting but its entry was never called; MISSED = never listed while the page was open;
 *  AWAY = the page was closed when it fired. */
export type Verdict = "CALLED" | "LATE" | "SEEN" | "MISSED" | "AWAY";
export const VERDICTS: readonly Verdict[] = ["CALLED", "LATE", "SEEN", "MISSED", "AWAY"];
export type Judged = { verdict: Verdict; /** Minutes from the entry to the live call (or the late listing). */ delayMin: number | null };

export const trackKey = (symbol: string, dir: Dir) => `${symbol}:${dir}`;

/** What a lane listing adds to a ticker's record: only the first time in each lane is kept. Null = nothing new. */
export function observe(t: Track | undefined, seen: Pick<Seen, "lane" | "entryAt">, now: number): Track | null {
  if (seen.lane === "ENTER" || seen.lane === "START_ENTER") {
    const lane = seen.lane === "ENTER" ? "ENTER" : "START";
    const first = t?.calledAt == null ? { calledAt: now, calledLane: lane, calledEntryAt: seen.entryAt ?? now } as const : null;
    // A ticker with its early entry on is also in Trend starting.
    const start = seen.lane === "START_ENTER" && t?.startAt == null ? { startAt: now } : null;
    return first || start ? { ...first, ...start } : null;
  }
  if (seen.lane === "READY") return t?.readyAt == null ? { readyAt: now } : null;
  if (seen.lane === "START") return t?.startAt == null ? { startAt: now } : null;
  return t?.lateAt == null ? { lateAt: now } : null;
}

/** Was the page open when this entry fired (or within the first minutes after it)? */
export const watching = (firedAt: number, spans: readonly Span[]) => spans.some((s) => s.from <= firedAt + C.track.watchMin * 60 && s.to >= firedAt);

/** How one fired entry was handled live. */
export function judge(firedAt: number, t: Track | undefined, spans: readonly Span[]): Judged {
  const mins = (at: number) => Math.max(0, Math.round(((at - firedAt) / 60) * 10) / 10);
  if (t?.calledAt != null) {
    const same = Math.abs((t.calledEntryAt ?? t.calledAt) - firedAt) <= C.track.matchMin * 60;
    return { verdict: same ? "CALLED" : "LATE", delayMin: mins(t.calledAt) };
  }
  if (t?.lateAt != null) return { verdict: "LATE", delayMin: mins(t.lateAt) };
  if (!watching(firedAt, spans)) return { verdict: "AWAY", delayMin: null };
  return { verdict: t?.readyAt != null || t?.startAt != null ? "SEEN" : "MISSED", delayMin: null };
}

/** The open page reports in: the running stretch is extended, or a new one starts after a silence. */
export function beat(spans: readonly Span[], now: number): Span[] {
  const last = spans.at(-1);
  if (last && now - last.to <= C.track.gapSec) return [...spans.slice(0, -1), { from: last.from, to: Math.max(last.to, now) }];
  return [...spans, { from: now, to: now }];
}

export type Tally = Record<Verdict, number> & { entries: number; /** Entries fired while the page was open. */ watched: number; winners: number; winnersCalled: number };
/** The day's count by verdict; Target 1 winners are counted among the entries fired while the page was open. */
export function tally(rows: readonly { verdict: Verdict; result: "T1" | "STOP" | "OPEN" }[]): Tally {
  const out: Tally = { CALLED: 0, LATE: 0, SEEN: 0, MISSED: 0, AWAY: 0, entries: rows.length, watched: 0, winners: 0, winnersCalled: 0 };
  for (const r of rows) {
    out[r.verdict] += 1;
    if (r.verdict !== "AWAY") { out.watched += 1; if (r.result === "T1") { out.winners += 1; if (r.verdict === "CALLED") out.winnersCalled += 1; } }
  }
  return out;
}
