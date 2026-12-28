import { MATTY_CONFIG, type MattyConfig } from "./config";
import { etMinuteOfDay, etOffsetSec } from "@/lib/potter/engine";
import { monthClose, rankSignals, TF_NAME, type ScanResult, type Setup, type Signal, type Tf } from "./engine";

/** Display only: words a signal the scanner already made. It never changes a signal. */
export const BRIEF = {
  /** Share of the way from entry to Target 1 below which a fired trade is still early. */
  early: 1 / 3,
  /** ...and above which most of the move is done: the playbook's "do not chase". */
  late: 2 / 3,
  /** With no target level to measure against: percent past the entry level at which a setup that has not fired has already run. */
  chasePct: 1,
};

/** A setup still waiting for its closing candle whose price has already run past the entry level: a third of the way to Target 1, or `chasePct` percent
 *  with no target. The move has happened, so it is not an entry coming up. A sweep enters on the close back, so it never counts. */
export function ranPast(s: Pick<Signal, "setup" | "status" | "side" | "trigger" | "t1">, now: number): boolean {
  if (s.status !== "READY" || s.setup === "Blind Man" || !(s.trigger > 0)) return false;
  const sign = s.side === "Calls" ? 1 : -1, past = sign * (now - s.trigger);
  if (past <= 0) return false;
  const span = s.t1 == null ? 0 : sign * (s.t1 - s.trigger);
  return span > 0 ? past / span >= BRIEF.early : (past / s.trigger) * 100 >= BRIEF.chasePct;
}

/** What the trade is, in the playbook's own terms: the bet, and what ends it. */
export const SETUP_BET: Record<Setup, { kind: string; bet: string; out: string }> = {
  "Box": { kind: "Breakout", bet: "Price went sideways in a box and a candle closed outside it. The bet: it keeps going to the next major level.", out: "a candle closes back inside the box" },
  "Gap Fill": { kind: "Gap fill", bet: "The stock opened away from yesterday's close and a 15-minute candle confirmed the way back. The bet: it travels back to fill the gap.", out: "a candle closes back through the trigger level" },
  "Get Money": { kind: "Fade", bet: "One huge candle ran too far. The bet is against it: price gives the move back through the levels it swallowed.", out: "a candle of the huge candle's own timeframe closes beyond its extreme" },
  "Blind Man": { kind: "Stop-hunt reversal", bet: "Price poked past a major level, grabbed the stops and a 5-minute candle closed back. The bet: it runs to the other end of the range.", out: "price goes past the wick that swept the level" },
};

export type Urgency = "NOW" | "MOVING" | "LATE" | "STOP" | "READY" | "WATCH";
export type Brief = {
  urgency: Urgency;
  /** Two or three words for the badge. */
  word: string;
  /** One sentence: why that badge. */
  why: string;
  /** Day trade or swing, from the playbook's premium-stop split. */
  horizon: "Day trade" | "Swing trade";
  /** How far price has travelled from the entry to Target 1 (0 = at entry, 1 = at target); null without a target or before it fires. */
  progress: number | null;
  /** Move since the entry in the trade's direction, % of the entry price; null before it fires. */
  sincePct: number | null;
  /** Distance still to go to Target 1, % of the price now. */
  toT1Pct: number | null;
  /** Distance from the price now to the stop level, % of the price now (negative: already through it). */
  toStopPct: number;
  /** Distance from the price now to the trigger, % (Ready / Watch). */
  toTriggerPct: number;
};

/** Reads how urgent a signal is from where price stands between its stop, entry and Target 1. */
export function tradeBrief(s: Pick<Signal, "setup" | "status" | "side" | "trigger" | "stop" | "t1" | "premiumStop" | "late">, now: number, cfg: MattyConfig = MATTY_CONFIG): Brief {
  const sign = s.side === "Calls" ? 1 : -1;
  const pct = (d: number) => (now > 0 ? (d / now) * 100 : 0);
  const horizon = s.premiumStop === cfg.premiumStopSwing ? "Swing trade" : "Day trade";
  const toStopPct = pct(sign * (now - s.stop)), toTriggerPct = pct(Math.abs(s.trigger - now));
  const toT1Pct = s.t1 == null ? null : pct(sign * (s.t1 - now));
  const base = { horizon, toStopPct, toTriggerPct, toT1Pct } as const;
  if (s.late) return { ...base, urgency: "LATE", word: "Already moved", why: "Price already ran past this setup before an entry could be taken. Chasing it is one of the two loss patterns; the next level will come.", progress: null, sincePct: null };
  if (s.status === "WATCH") return { ...base, urgency: "WATCH", word: "Not yet", why: "Price is not at the trigger. Nothing to do but mark the level.", progress: null, sincePct: null };
  if (s.status === "READY") {
    // Sweeps enter on the close back, so "through" only means something for the three close-beyond setups.
    const through = s.setup !== "Blind Man" && sign * (now - s.trigger) > 0;
    if (ranPast(s, now)) return { ...base, urgency: "LATE", word: "Already ran", why: "Price ran past the entry level before its candle closed. The move has happened; chasing it is one of the two loss patterns.", progress: null, sincePct: null };
    return through
      ? { ...base, urgency: "READY", word: "Breaking now", why: "Price is through the level inside a candle that has not closed. The entry is that close, not before.", progress: null, sincePct: null }
      : { ...base, urgency: "READY", word: "Get ready", why: "Price is at the level. The entry is the closing candle, not before.", progress: null, sincePct: null };
  }
  const sincePct = s.trigger > 0 ? (sign * (now - s.trigger) / s.trigger) * 100 : 0;
  const span = s.t1 == null ? 0 : sign * (s.t1 - s.trigger);
  const progress = span > 0 ? Math.max(0, Math.min(1, (sign * (now - s.trigger)) / span)) : null;
  const fired = { ...base, progress, sincePct };
  if (sign * (now - s.stop) < 0) return { ...fired, urgency: "STOP", word: "At the stop", why: "Price is back through the stop level. Do not enter; the trade ends if a candle closes there." };
  if (progress == null) return { ...fired, urgency: "NOW", word: "Fired", why: "The trigger candle has closed. There is no target level to measure the move against." };
  if (progress < BRIEF.early) return { ...fired, urgency: "NOW", word: "Entry is here", why: "The trigger candle has closed and almost all of the move to Target 1 is still ahead." };
  if (progress < BRIEF.late) return { ...fired, urgency: "MOVING", word: "Already moving", why: "Part of the move to Target 1 is done. Less is left for a new entry." };
  return { ...fired, urgency: "LATE", word: "Late: don't chase", why: "Most of the move to Target 1 is done. Chasing a missed entry is one of the two loss patterns." };
}

/** The one sentence that ends the trade, from the signal's own stop (the same level the scanner invalidates it on). */
export function exitRule(s: Pick<Signal, "setup" | "side" | "stop" | "tf">): string {
  const calls = s.side === "Calls", p = s.stop.toFixed(2), tf = TF_NAME[s.tf];
  if (s.setup === "Blind Man") return `price goes ${calls ? "under" : "over"} ${p}, just past the wick that swept the level`;
  if (s.setup === "Get Money") return `a ${tf} candle closes ${calls ? "below" : "above"} ${p}, the huge candle's extreme`;
  if (s.setup === "Box") return `a ${tf} candle closes back inside the box, ${calls ? "below" : "above"} ${p}`;
  return `a candle closes back ${calls ? "below" : "above"} ${p}`;
}
/** Touches the playbook asks of each setup's level: three bounces a box side, three for a major level, two for a Get Money trapped level. */
export const touchesNeeded = (setup: Setup, cfg: MattyConfig = MATTY_CONFIG): number => (setup === "Get Money" ? cfg.trappedMinTouches : setup === "Box" ? cfg.boxMinTests : cfg.majorTouches);

export type PlanRow = { r: ScanResult; /** The ticker's best setup that is coming up or just fired. */ lead: Signal | null; /** The nearer two-way trigger: calls above the level over price, puts below the one under it. */ near: { side: "Calls" | "Puts"; price: number; pct: number } | null };
/** The two-way plan closest to a decision first: tickers with a setup coming up or just fired (`active`), then the nearest major level; the watchlist's order breaks ties. */
export function orderPlans(results: readonly ScanResult[], active: (s: Signal) => boolean): PlanRow[] {
  const rank = (s: Signal | null) => (!s ? 2 : s.status === "READY" ? 0 : 1);
  return results.map((r, i) => {
    const p = r.plan.price, sides = [
      ...(r.plan.above ? [{ side: "Calls" as const, price: r.plan.above.high, pct: (Math.max(0, r.plan.above.high - p) / p) * 100 }] : []),
      ...(r.plan.below ? [{ side: "Puts" as const, price: r.plan.below.low, pct: (Math.max(0, p - r.plan.below.low) / p) * 100 }] : []),
    ].filter((x) => Number.isFinite(x.pct)).sort((a, b) => a.pct - b.pct);
    return { row: { r, lead: rankSignals(r.signals.filter(active))[0] ?? null, near: sides[0] ?? null } satisfies PlanRow, i };
  }).sort((a, b) => rank(a.row.lead) - rank(b.row.lead) || (a.row.near?.pct ?? Infinity) - (b.row.near?.pct ?? Infinity) || a.i - b.i).map((x) => x.row);
}

/** The one sentence that makes the entry: which candle has to close where. */
export function entryRule(s: Pick<Signal, "setup" | "status" | "side" | "trigger" | "zoneLow" | "zoneHigh" | "confirmTf">): string {
  const calls = s.side === "Calls", p = (n: number) => n.toFixed(2), tf = TF_NAME[s.confirmTf];
  if (s.setup === "Blind Man") {
    const back = `a 5m candle closes back ${calls ? "above" : "below"} ${p(calls ? s.zoneHigh : s.zoneLow)}`;
    return s.status === "READY" ? back : `price wicks ${calls ? "under" : "over"} the level and ${back}`;
  }
  return `a ${tf} candle closes ${calls ? "above" : "below"} ${p(s.trigger)}`;
}

/** When the candle that can confirm closes next (regular session, New York), or null while the market is shut. Holidays are not known here. */
export function nextClose(tf: Tf, now: number): number | null {
  const local = now + etOffsetSec(now), dow = new Date(local * 1000).getUTCDay(), min = etMinuteOfDay(now);
  if (dow === 0 || dow === 6 || min < 570 || min >= 960) return null;
  const dayStart = now - (min * 60 + (local % 60));
  const at = (m: number) => dayStart + Math.min(960, m) * 60;
  const step = (size: number, from: number) => from + (Math.floor((min - from) / size) + 1) * size;
  if (tf === "M") return monthClose(now);
  if (tf === "5m") return at(step(5, 570));
  if (tf === "15m") return at(step(15, 570));
  if (tf === "1H") return at(step(60, 570));
  if (tf === "4H") return at(min < 810 ? 810 : 960);
  return at(960) + (tf === "W" ? (5 - dow) * 86400 : 0);
}

/**
 * The entries that have not happened yet, best first: Ready setups only, and none whose price has already run
 * past its entry (`ranPast`). Those with a level to aim at lead, then the nearest to the price that makes the
 * entry (so a stock sitting at its level comes before one that is running), then the scanner's own ranking.
 */
export function rankUpcoming(signals: readonly Signal[], priceOf: (ticker: string) => number | undefined): Signal[] {
  const through = (s: Signal) => { const now = priceOf(s.ticker); return now != null && s.setup !== "Blind Man" && (s.side === "Calls" ? now > s.trigger : now < s.trigger); };
  // A sweep enters on the close back over the level's far edge; the others on a close beyond the trigger. Tenths of a percent, so near-ties keep the scanner's order.
  const away = (s: Signal) => { const now = priceOf(s.ticker), at = s.setup === "Blind Man" ? (s.side === "Calls" ? s.zoneHigh : s.zoneLow) : s.trigger; return now == null || !(now > 0) ? Infinity : Math.round((Math.abs(now - at) / now) * 1000); };
  const ranked = rankSignals(signals.filter((s) => s.status === "READY" && !ranPast(s, priceOf(s.ticker) ?? s.trigger))), place = new Map(ranked.map((s, i) => [s, i]));
  return ranked.sort((a, b) => Number(b.t1 != null) - Number(a.t1 != null) || away(a) - away(b) || Number(through(b)) - Number(through(a)) || (place.get(a) ?? 0) - (place.get(b) ?? 0));
}
