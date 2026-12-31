// Display only: the Weekly and 24H boxes as one list ordered by how close each is to an entry. Nothing here changes a signal.
import { POTTER_CONFIG, type PotterConfig } from "./config";
import { TFS, type ScanResult, type Signal } from "./engine";

/**
 * Where a swing box stands, most actionable first: FIRED = the confirming candle closed out through the wall this hour;
 * CLOSING = the 24H candle is outside the wall in the end-of-day window (the playbook's swing entry); READY = through the
 * wall now, confirming close pending; HOLDING = outside the wall today, decided at the close; CLOSED = the last 24H candle
 * closed outside (the entry was that close); WATCH = at the wall.
 */
export const SWING_STAGES = ["FIRED", "CLOSING", "READY", "HOLDING", "CLOSED", "WATCH"] as const;
export type SwingStage = (typeof SWING_STAGES)[number];
export const SWING_WORD: Record<SwingStage, string> = { FIRED: "Fired", CLOSING: "Closing outside", READY: "Through the wall", HOLDING: "Outside today", CLOSED: "Closed outside", WATCH: "At the wall" };
export const SWING_NEXT: Record<SwingStage, string> = {
  FIRED: "Confirming close is in: the entry is now",
  CLOSING: "Enter at today's close if the 24H candle stays outside",
  READY: "Needs the confirming close",
  HOLDING: "Decide at the close, from 15:30 ET",
  CLOSED: "The entry was that close; next is a retest of the wall",
  WATCH: "Arm the level and wait",
};
export type SwingRow = {
  s: Signal; stage: SwingStage;
  /** The call level (box top) or put level (floor) this setup breaks. */
  wall: number;
  /** How far the newest price is from that wall, percent of the wall; negative = already through it. */
  awayPct: number;
};

export function swingStage(s: Signal): SwingStage {
  if (s.swing) return s.swing.phase;
  return s.status === "TRIGGERED" ? "FIRED" : s.status;
}

/** Every Weekly and 24H setup and end-of-day read, one row per ticker and timeframe (its most advanced stage), nearest its entry first. */
export function swingLadder(results: readonly ScanResult[], cfg: PotterConfig = POTTER_CONFIG): SwingRow[] {
  const rank = (st: SwingStage) => SWING_STAGES.indexOf(st), best = new Map<string, SwingRow>();
  for (const r of results) {
    for (const s of [...r.signals, ...(r.swing ?? [])]) {
      if (!cfg.swingTfs.includes(s.tf)) continue;
      const stage = swingStage(s), sign = s.dir === "Long" ? 1 : -1;
      // A fired or closed entry's stop is the wall it broke; a waiting one's trigger is.
      const wall = s.status === "TRIGGERED" ? s.stop : s.trigger;
      const row: SwingRow = { s, stage, wall, awayPct: wall > 0 && Number.isFinite(s.live) ? (sign * (wall - s.live) / wall) * 100 : Infinity };
      const key = `${s.ticker}|${s.tf}`, had = best.get(key);
      if (!had || rank(stage) < rank(had.stage)) best.set(key, row);
    }
  }
  return [...best.values()].sort((a, b) => rank(a.stage) - rank(b.stage) || Math.abs(a.awayPct) - Math.abs(b.awayPct) || TFS.indexOf(a.s.tf) - TFS.indexOf(b.s.tf) || a.s.ticker.localeCompare(b.s.ticker));
}
