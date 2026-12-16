// Recurring patterns across the logged sessions, and what to review or rewrite for each.
// Counted from the log only: every number comes from stored entries, never from an estimate.
import { etOffsetSec } from "@/lib/potter/engine";
import { PAGE_NAME, SESSION_CONFIG as C, type Dir, type Result, type ReviewPage, type Verdict } from "./log";

export type Row = {
  page: ReviewPage; day: string; symbol: string; dir: Dir; setup: string; tf: string;
  firedAt: number | null; verdict: Verdict; result: Result; delayMin: number | null; bestPct: number | null;
};
export type Stats = {
  entries: number; called: number; late: number; missed: number; seen: number; away: number; unconfirmed: number;
  /** Entries fired while the page was open (not away, not unconfirmed). */
  watched: number; /** Watched entries that were not called in time. */ notCalled: number;
  wins: number; losses: number; /** Winners among the watched entries, and those of them not called. */ winsWatched: number; winsNotCalled: number; avgDelayMin: number | null; days: number;
};
export function stats(rows: readonly Row[]): Stats {
  const s: Stats = { entries: rows.length, called: 0, late: 0, missed: 0, seen: 0, away: 0, unconfirmed: 0, watched: 0, notCalled: 0, wins: 0, losses: 0, winsWatched: 0, winsNotCalled: 0, avgDelayMin: null, days: new Set(rows.map((r) => r.day)).size };
  let delay = 0, delays = 0;
  for (const r of rows) {
    if (r.verdict === "CALLED") s.called += 1; else if (r.verdict === "LATE") s.late += 1; else if (r.verdict === "MISSED") s.missed += 1;
    else if (r.verdict === "SEEN") s.seen += 1; else if (r.verdict === "AWAY") s.away += 1; else s.unconfirmed += 1;
    if (r.verdict === "UNCONFIRMED") continue;
    if (r.result === "WIN") s.wins += 1; else if (r.result === "LOSS") s.losses += 1;
    if (r.verdict === "AWAY") continue;
    s.watched += 1;
    if (r.result === "WIN") s.winsWatched += 1;
    if (r.verdict !== "CALLED") { s.notCalled += 1; if (r.result === "WIN") s.winsNotCalled += 1; }
    if (r.delayMin != null && (r.verdict === "CALLED" || r.verdict === "LATE")) { delay += r.delayMin; delays += 1; }
  }
  s.avgDelayMin = delays ? Math.round((delay / delays) * 10) / 10 : null;
  return s;
}

const TIMES: [number, string][] = [[630, "the first hour (9:30–10:30)"], [720, "10:30–12:00"], [840, "12:00–14:00"], [900, "14:00–15:00"], [961, "the last hour (15:00–16:00)"]];
/** The part of the session an entry fired in. */
export function timeBucket(firedAt: number): string {
  const local = firedAt + etOffsetSec(firedAt), min = Math.floor((((local % 86400) + 86400) % 86400) / 60);
  return TIMES.find(([end]) => min < end)?.[1] ?? "outside the session";
}

export type Kind = "MISS" | "LOSS" | "SLOW" | "UNCONFIRMED" | "AWAY";
export type Dim = "page" | "setup" | "tf" | "dir" | "time" | "symbol";
export type Finding = {
  page: ReviewPage; kind: Kind; dim: Dim; /** What the group is, in words: "4H boxes", "the first hour (9:30–10:30)", "NVDA". */ label: string;
  /** The counted fact. */ fact: string;
  /** Seen on at least two sessions. */ recurring: boolean; days: number;
  /** REWRITE = the rule itself keeps failing; REVIEW = look at it first. */ action: "REVIEW" | "REWRITE"; advice: string;
  /** For ordering only: entries affected, weighted up when it recurs. */ weight: number;
};

const pct = (n: number, of: number) => `${Math.round((n / of) * 100)}%`;
const MISS_WHY: Record<ReviewPage, string> = {
  focused: "Focused only pulls the tickers of the open tab, and alerts an entry for five minutes. Check whether these were on the open tab and inside the live pull when they fired.",
  ellyd: "EllyD follows a limited board of live charts and picks it from closing prices, so a wick tap of the 8 EMA can be invisible to it. Check why these were not on the board when they fired.",
  potter: "Potter fires on a fresh 1H close and rescans every ten minutes. Check that a rescan lands right after each hourly close and that the fired window is long enough to be seen.",
  matty: "Matty downloads 5-minute candles only after a gap or near a major level, and re-reads Ready tickers each minute. Check whether these had their intraday candles before the entry.",
};
const LOSS_WHY: Record<ReviewPage, string> = {
  focused: "the 13 EMA touch after a 15m break (how stretched the touch may be, and the target it is given)",
  ellyd: "the level gates and the pullback that triggers this entry",
  potter: "box quality, the untouched space ahead and how far the 1H candle must close beyond the wall",
  matty: "level strength, the confirming candle and the no-chase rule",
};
const DIM_WORD: Record<Dim, (label: string) => string> = {
  page: () => "all entries", setup: (l) => `${l} entries`, tf: (l) => `${l} setups`, dir: (l) => (l === "LONG" ? "long entries" : "short entries"),
  time: (l) => `entries in ${l}`, symbol: (l) => l,
};

/** The recurring patterns in the logged entries, strongest first. */
export function findPatterns(rows: readonly Row[]): Finding[] {
  const out: Finding[] = [];
  const pages = [...new Set(rows.map((r) => r.page))];
  for (const page of pages) {
    const mine = rows.filter((r) => r.page === page), base = stats(mine);
    const baseMiss = base.watched ? base.notCalled / base.watched : 0, decidedAll = base.wins + base.losses, baseLoss = decidedAll ? base.losses / decidedAll : 0;
    const groups: { dim: Dim; label: string; rows: Row[] }[] = [{ dim: "page", label: PAGE_NAME[page], rows: mine }];
    const by = (dim: Dim, of: (r: Row) => string | null) => {
      const map = new Map<string, Row[]>();
      for (const r of mine) { const k = of(r); if (k) map.set(k, [...(map.get(k) ?? []), r]); }
      // A split with a single value says nothing the page total does not.
      if (map.size > 1) for (const [label, list] of map) groups.push({ dim, label, rows: list });
    };
    by("setup", (r) => r.setup || null); by("tf", (r) => r.tf || null); by("dir", (r) => r.dir);
    by("time", (r) => (r.firedAt == null ? null : timeBucket(r.firedAt))); by("symbol", (r) => r.symbol);
    for (const g of groups) {
      const s = stats(g.rows), what = DIM_WORD[g.dim](g.label), recurring = s.days >= 2;
      const top = g.dim === "page";
      const missRate = s.watched ? s.notCalled / s.watched : 0;
      if (s.watched >= C.minGroup && missRate >= C.missShare && (top || missRate >= baseMiss + C.overPage)) {
        out.push({
          page, kind: "MISS", dim: g.dim, label: g.label, recurring, days: s.days,
          fact: `${s.notCalled} of ${s.watched} ${what} fired with the page open were not called in time (${pct(s.notCalled, s.watched)})${s.winsNotCalled ? `; ${s.winsNotCalled} of them reached target` : ""}.`,
          action: recurring && !top && g.dim !== "symbol" ? "REWRITE" : "REVIEW",
          advice: g.dim === "symbol" ? `${g.label} keeps firing without being called. ${MISS_WHY[page]}` : MISS_WHY[page],
          weight: (s.notCalled + s.winsNotCalled) * (recurring ? 1.5 : 1),
        });
      }
      const decided = s.wins + s.losses, lossRate = decided ? s.losses / decided : 0;
      if (decided >= C.minDecided && lossRate >= C.lossShare && (top || lossRate >= baseLoss + C.overPage)) {
        out.push({
          page, kind: "LOSS", dim: g.dim, label: g.label, recurring, days: s.days,
          fact: `${s.losses} of ${decided} finished ${what} stopped out before target (${pct(s.losses, decided)}).`,
          action: recurring ? "REWRITE" : "REVIEW",
          advice: `${recurring ? "This keeps losing across sessions: rewrite or tighten" : "One session so far: review"} the rule that qualifies ${top ? "these entries" : what} — ${LOSS_WHY[page]}.`,
          weight: s.losses * (recurring ? 1.5 : 1),
        });
      }
      if (!top) continue;
      if (s.avgDelayMin != null && s.called + s.late >= C.minGroup && s.avgDelayMin >= C.slowMin[page]) {
        out.push({ page, kind: "SLOW", dim: "page", label: g.label, recurring, days: s.days, fact: `Entries reached the page ${s.avgDelayMin} minutes after they fired, on average over ${s.called + s.late} entries.`, action: recurring ? "REWRITE" : "REVIEW", advice: "The refresh timing is the cause, not the entry rule: pull or rescan at the candle close the entry depends on.", weight: (s.called + s.late) * (recurring ? 1 : 0.6) });
      }
      if (s.unconfirmed >= C.unconfirmedMin) {
        out.push({ page, kind: "UNCONFIRMED", dim: "page", label: g.label, recurring, days: s.days, fact: `${s.unconfirmed} entries were alerted live that the finished candles no longer give.`, action: recurring ? "REWRITE" : "REVIEW", advice: "An alert is reading a candle that had not closed, or a price the feed later corrected. Review what the live signal reads at the moment it fires.", weight: s.unconfirmed * (recurring ? 1.5 : 1) });
      }
      if (s.entries >= C.minGroup && s.away / s.entries >= C.awayShare) {
        out.push({ page, kind: "AWAY", dim: "page", label: g.label, recurring, days: s.days, fact: `${s.away} of ${s.entries} entries fired while the page was closed (${pct(s.away, s.entries)}).`, action: "REVIEW", advice: "Not a rule problem: these could not be called because the page was not open. Keep the page open in a tab during the session to have them measured.", weight: s.away * 0.5 });
      }
    }
  }
  return out.sort((a, b) => b.weight - a.weight);
}
