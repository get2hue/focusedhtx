// Display only: how the Potter page reads and arranges the signals the engine already made. Nothing here changes a signal.
import { POTTER_CONFIG, type PotterConfig } from "./config";
import { entryDistancePct, type Setup, type Signal, type Tf } from "./engine";

/** Where a fired entry stands now: still at its entry, part of the move done, most of it done, or back through its stop. */
export type EntryState = "HERE" | "MOVING" | "LATE" | "STOPPED";
export type EntryRead = {
  state: EntryState;
  /** Two or three words for the card. */
  word: string;
  /** Share of the way from the entry to Target 1 (0 = at the entry, 1 = at the target); null with no target ahead. */
  progress: number | null;
  /** Distance still to go to Target 1, percent of the price now; null with no target. */
  toT1Pct: number | null;
};
const ENTRY_RANK: Record<EntryState, number> = { HERE: 0, MOVING: 1, LATE: 2, STOPPED: 3 };
const ENTRY_WORD: Record<EntryState, string> = { HERE: "Entry is here", MOVING: "Already moving", LATE: "Don't chase", STOPPED: "Stop crossed" };

/** Reads a FIRED setup against the price now. Null for a setup that has not fired or with no price. */
export function entryRead(s: Pick<Signal, "status" | "dir" | "trigger" | "stop" | "targets">, now: number, cfg: PotterConfig = POTTER_CONFIG): EntryRead | null {
  if (s.status !== "TRIGGERED" || !Number.isFinite(now) || !(now > 0)) return null;
  const sign = s.dir === "Long" ? 1 : -1, t1 = s.targets[0]?.price ?? null;
  const span = t1 == null ? 0 : sign * (t1 - s.trigger);
  const progress = span > 0 ? Math.max(0, (sign * (now - s.trigger)) / span) : null;
  const toT1Pct = t1 == null ? null : (sign * (t1 - now) / now) * 100;
  const state: EntryState = sign * (now - s.stop) < 0 ? "STOPPED"
    : progress == null || progress < cfg.entryRead.early ? "HERE"
    : progress < cfg.entryRead.late ? "MOVING" : "LATE";
  return { state, word: ENTRY_WORD[state], progress: progress == null ? null : Math.min(1, progress), toT1Pct };
}

/** A ranked list with its fired setups reordered so the ones still at their entry lead; the rest keeps its order. */
export function entriesFirst(ranked: readonly Signal[], cfg: PotterConfig = POTTER_CONFIG): Signal[] {
  const rank = (s: Signal) => ENTRY_RANK[entryRead(s, s.live, cfg)?.state ?? "HERE"];
  const fired = ranked.filter((s) => s.status === "TRIGGERED").map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i);
  let k = 0;
  return ranked.map((s) => (s.status === "TRIGGERED" ? fired[k++]!.s : s));
}

// ---- The user's own record: how each kind of fired entry went in his recorded sessions (Session review) ----
/** Finished entries of one setup on one timeframe: how many reached Target 1 and how many were stopped first. */
export type TrackRecord = { wins: number; losses: number };
export type RecordTier = "WORKS" | "STOPS" | "UNPROVEN";
/** Entries needed before a record says anything, the share at target that counts as working, and the share under which it keeps stopping. */
export const RECORD = { minDecided: 8, works: 0.6, stops: 0.35 } as const;
export const recordKey = (setup: string, tfName: string) => `${setup}|${tfName}`;
export function recordTier(r: TrackRecord | undefined): RecordTier {
  const n = r ? r.wins + r.losses : 0;
  if (!r || n < RECORD.minDecided) return "UNPROVEN";
  return r.wins / n >= RECORD.works ? "WORKS" : r.wins / n <= RECORD.stops ? "STOPS" : "UNPROVEN";
}
/** The record in the card's words, or nothing while there are too few finished entries to say. */
export function recordWord(r: TrackRecord | undefined): string {
  const tier = recordTier(r);
  if (!r || tier === "UNPROVEN") return "";
  const n = r.wins + r.losses;
  return tier === "WORKS" ? `Yours: ${r.wins} of ${n} reached target` : `Yours: ${r.losses} of ${n} stopped first`;
}
/** Fired setups reordered by the user's record: the kinds that have reached target for him lead, the kinds that keep
 *  stopping go last; everything else, and every waiting setup, keeps its place. Order only: no signal is changed. */
export function byRecord(ranked: readonly Signal[], tierOf: (s: Signal) => RecordTier): Signal[] {
  const place: Record<RecordTier, number> = { WORKS: 0, UNPROVEN: 1, STOPS: 2 };
  const fired = ranked.filter((s) => s.status === "TRIGGERED").map((s, i) => ({ s, i })).sort((a, b) => place[tierOf(a.s)] - place[tierOf(b.s)] || a.i - b.i);
  let k = 0;
  return ranked.map((s) => (s.status === "TRIGGERED" ? fired[k++]!.s : s));
}

/** One card: the best-ranked setup of a box, and the other timeframes that show the same box in the same state and direction. */
export type SignalGroup = { lead: Signal; also: Signal[] };
/** Folds a ranked list so one box seen on several timeframes is one card (`Signal.sameBoxOn` is the engine's own match). */
export function groupSameBox(ranked: readonly Signal[]): SignalGroup[] {
  const out: SignalGroup[] = [], byKey = new Map<string, SignalGroup[]>();
  for (const s of ranked) {
    const key = `${s.ticker}|${s.dir}|${s.status}`, groups = byKey.get(key) ?? [];
    const home = groups.find((g) => [g.lead, ...g.also].some((m) => m.tf !== s.tf && (m.sameBoxOn.includes(s.tf) || s.sameBoxOn.includes(m.tf))));
    if (home) { home.also.push(s); continue; }
    const g: SignalGroup = { lead: s, also: [] };
    groups.push(g); byKey.set(key, groups); out.push(g);
  }
  return out;
}
export const groupTfs = (g: SignalGroup): Tf[] => [g.lead.tf, ...g.also.map((s) => s.tf)];

/** The tickers worth re-reading right after a confirming candle closes: every Ready one, then Watch ones within `nearPct` of their line, nearest first. */
export function hotTickers(signals: readonly Signal[], max: number, nearPct: number): string[] {
  const ready = signals.filter((s) => s.status === "READY").sort((a, b) => entryDistancePct(a) - entryDistancePct(b));
  const watch = signals.filter((s) => s.status === "WATCH" && entryDistancePct(s) <= nearPct).sort((a, b) => entryDistancePct(a) - entryDistancePct(b));
  return [...new Set([...ready, ...watch].map((s) => s.ticker))].slice(0, max);
}

/** The playbook's setups as board filters. Wall setups are what the scanner lists; inside-box setups were switched off on Dec 16 and are read only for their own filter. */
export const WALL_SETUPS: readonly Setup[] = ["Breakout", "Breakdown", "Retest"];
export const INSIDE_SETUPS: readonly Setup[] = ["Cost Basis Break", "Punchback", "Punchdown", "Floor Punchback", "Top Rejection", "Floor Reclaim"];
export const isInsideSetup = (setup: Setup | null): boolean => setup != null && INSIDE_SETUPS.includes(setup);
/** The engine's own rules with its inside-box entries switched back on; every other gate (impulse, untouched space, confirming close) is unchanged. */
export const insideConfig = (cfg: PotterConfig = POTTER_CONFIG): PotterConfig => ({ ...cfg, wallEntriesOnly: false, earlyEntries: true });
/** From a scan made with `insideConfig`: only the inside-box setups, so the wall-break list is never touched by it. */
export const insideOnly = (signals: readonly Signal[]): Signal[] => signals.filter((s) => INSIDE_SETUPS.includes(s.setup));
export type CbSide = "ABOVE" | "BELOW";
/** Which side of the box's cost basis the newest price is on; null exactly on it. */
export const cbSideOf = (s: Pick<Signal, "live" | "cb">): CbSide | null => (s.live > s.cb ? "ABOVE" : s.live < s.cb ? "BELOW" : null);
export type BoardFilter = { setup: Setup | null; cb: CbSide | null };
export const matchesBoard = (s: Pick<Signal, "setup" | "live" | "cb">, f: BoardFilter): boolean => (f.setup == null || s.setup === f.setup) && (f.cb == null || cbSideOf(s) === f.cb);
