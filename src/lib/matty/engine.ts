// MattyDayTrades scanner: levels are the strategy. Levels are drawn first, every ticker gets a
// two-way plan, and setups come only from levels. It finds and ranks setups; it never places trades.
// Signals read closed candles only (no lookahead).
import { etMinuteOfDay, etOffsetSec, type Bar } from "@/lib/potter/engine";
import { MATTY_CONFIG, type MattyConfig } from "./config";

export type Candle = Bar & { end: number };
export type Tf = "M" | "W" | "D" | "4H" | "1H" | "15m" | "5m";
export const TF_NAME: Record<Tf, string> = { M: "Monthly", W: "Weekly", D: "Daily", "4H": "4H", "1H": "1H", "15m": "15m", "5m": "5m" };
const TF_RANK: Record<Tf, number> = { M: 5, W: 4, D: 3, "4H": 2, "1H": 1, "15m": 0, "5m": 0 };

// ---- candles ----
const etDay = (t: number) => Math.floor((t + etOffsetSec(t)) / 86400);
const closeOfDay = (t: number) => etDay(t) * 86400 + 16 * 3600 - etOffsetSec(t);
/** Regular session only (09:30–16:00 ET). */
export const regular = (bars: Bar[]) => bars.filter((b) => { const m = etMinuteOfDay(b.t); return m >= 570 && m < 960; });
export const toDaily = (bars: Bar[]): Candle[] => bars.map((b) => ({ ...b, end: closeOfDay(b.t) }));
export const withEnd = (bars: Bar[], sec: number): Candle[] => bars.map((b) => ({ ...b, end: Math.min(b.t + sec, closeOfDay(b.t)) }));
function group(bars: Candle[], keyOf: (b: Candle) => number, endOf: (b: Candle) => number): Candle[] {
  const out: Candle[] = [];
  let key = NaN;
  for (const b of bars) {
    const k = keyOf(b), last = out[out.length - 1];
    if (last && k === key) { last.h = Math.max(last.h, b.h); last.l = Math.min(last.l, b.l); last.c = b.c; }
    else { key = k; out.push({ ...b, end: endOf(b) }); }
  }
  return out;
}
/** Monday-to-Friday weeks; a week closes Friday 16:00 ET. */
export const toWeekly = (daily: Candle[]) => group(daily, (b) => Math.floor((etDay(b.t) + 3) / 7), (b) => (Math.floor((etDay(b.t) + 3) / 7) * 7 + 1) * 86400 + 16 * 3600 - etOffsetSec(b.t));
/** Calendar month, closed at the last weekday's 16:00 ET (exchange holidays are not supplied). */
export function monthClose(t: number): number {
  const local = new Date((t + etOffsetSec(t)) * 1000);
  const last = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0, 16));
  while (last.getUTCDay() === 0 || last.getUTCDay() === 6) last.setUTCDate(last.getUTCDate() - 1);
  const stamp = last.getTime() / 1000;
  return stamp - etOffsetSec(stamp);
}
/** Monthly OHLC from the existing daily feed; omit its first, potentially partial calendar month. */
export const toMonthly = (daily: Candle[]) => group(daily, (b) => {
  const d = new Date((b.t + etOffsetSec(b.t)) * 1000);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}, (b) => monthClose(b.t)).slice(1);
/** Two candles a session: 09:30–13:30 and 13:30–16:00 ET. */
export const to4H = (hourly: Candle[]) => group(hourly, (b) => etDay(b.t) * 2 + (etMinuteOfDay(b.t) >= 810 ? 1 : 0), (b) => etDay(b.t) * 86400 + (etMinuteOfDay(b.t) >= 810 ? 16 : 13.5) * 3600 - etOffsetSec(b.t));
export const to15m = (m5: Candle[]) => group(m5, (b) => Math.floor(b.t / 900), (b) => (Math.floor(b.t / 900) + 1) * 900);
export const closedAt = (bars: Candle[], now: number) => bars.filter((b) => b.end <= now);

/** Average true range of the `period` candles before index `end`. */
export function atr(bars: Bar[], period: number, end = bars.length): number {
  let sum = 0, n = 0;
  for (let i = Math.max(1, end - period); i < end; i++) {
    const b = bars[i]!, pc = bars[i - 1]!.c;
    sum += Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc)); n++;
  }
  const first = bars[0];
  return n ? sum / n : first ? first.h - first.l : 0;
}
const median = (a: number[]) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)]! : 0; };

// ---- level engine ----
export type Zone = { low: number; mid: number; high: number };
export type Level = Zone & { tf: Tf; kind: "resistance" | "support"; touches: number; lastTouch: number; major: boolean };
type Pivot = { t: number; price: number; kind: "H" | "L" };

/** Prior highs and lows: a candle whose high (low) beats `span` candles on each side. */
export function pivots(bars: Bar[], span: number, body = false): Pivot[] {
  // Standard levels plot off candle bodies (where buyers and sellers transacted); wicks are read only for trapped impulse levels and sweeps.
  const top = (b: Bar) => (body ? Math.max(b.o, b.c) : b.h), bot = (b: Bar) => (body ? Math.min(b.o, b.c) : b.l);
  const out: Pivot[] = [];
  for (let i = span; i < bars.length - span; i++) {
    const b = bars[i]!;
    let hi = true, lo = true;
    for (let j = i - span; j <= i + span; j++) {
      if (j === i) continue;
      const o = bars[j]!;
      if (j < i ? top(o) > top(b) : top(o) >= top(b)) hi = false;
      if (j < i ? bot(o) < bot(b) : bot(o) <= bot(b)) lo = false;
    }
    if (hi) out.push({ t: b.t, price: top(b), kind: "H" });
    if (lo) out.push({ t: b.t, price: bot(b), kind: "L" });
  }
  return out;
}

function cluster(points: Pivot[], tol: number): (Zone & { touches: number; lastTouch: number })[] {
  const sorted = points.slice().sort((a, b) => a.price - b.price);
  const out: (Zone & { touches: number; lastTouch: number })[] = [];
  let cur: Pivot[] = [];
  const flush = () => {
    if (!cur.length) return;
    const prices = cur.map((p) => p.price);
    out.push({ low: Math.min(...prices), high: Math.max(...prices), mid: prices.reduce((a, b) => a + b, 0) / prices.length, touches: cur.length, lastTouch: Math.max(...cur.map((p) => p.t)) });
    cur = [];
  };
  for (const p of sorted) {
    if (cur.length && p.price - cur[0]!.price > tol) flush();
    cur.push(p);
  }
  flush();
  return out;
}

/** Levels of one timeframe: prior highs cluster into resistance zones, prior lows into support zones. */
export function findLevels(bars: Candle[], tf: "M" | "W" | "D" | "4H" | "1H", cfg: MattyConfig = MATTY_CONFIG): Level[] {
  const use = bars.slice(-cfg.levelLookback[tf]);
  const tol = cfg.zoneAtr * atr(use, cfg.atrPeriod);
  const ps = pivots(use, cfg.pivotSpan, true);
  return (["H", "L"] as const).flatMap((kind) => cluster(ps.filter((p) => p.kind === kind), tol).map((z): Level => ({ ...z, tf, kind: kind === "H" ? "resistance" : "support", major: z.touches >= cfg.majorTouches })));
}

/** Top-down list: where zones overlap, the trade-grade one and then the bigger timeframe is kept. */
export function mergeLevels(all: Level[]): Level[] {
  const kept: Level[] = [];
  for (const l of all.slice().sort((a, b) => Number(b.major) - Number(a.major) || TF_RANK[b.tf] - TF_RANK[a.tf] || b.touches - a.touches)) {
    if (!kept.some((k) => l.low <= k.high && l.high >= k.low)) kept.push(l);
  }
  return kept.sort((a, b) => a.mid - b.mid);
}

/** The next levels beyond a price, nearest first: major ones, or minor ones when no major level is left. */
export function nextLevels(levels: Level[], price: number, up: boolean): Level[] {
  const beyond = levels.filter((l) => (up ? l.low > price : l.high < price)).sort((a, b) => (up ? a.mid - b.mid : b.mid - a.mid));
  const majors = beyond.filter((l) => l.major);
  return majors.length ? majors : beyond;
}

/** Voids: a tall, mostly-body daily candle whose body almost no other candle sits inside. */
export function thinZones(daily: Candle[], cfg: MattyConfig = MATTY_CONFIG): Zone[] {
  const use = daily.slice(-cfg.thinLookback);
  const out: Zone[] = [];
  for (let i = 1; i < use.length; i++) {
    const b = use[i]!, range = b.h - b.l, low = Math.min(b.o, b.c), high = Math.max(b.o, b.c);
    if (range < cfg.thinRangeAtr * atr(use, cfg.atrPeriod, i) || high - low < cfg.thinBodyPct * range) continue;
    const inside = use.filter((o, j) => j !== i && (o.o + o.c) / 2 > low && (o.o + o.c) / 2 < high).length;
    if (inside <= cfg.thinMaxBarsInside) out.push({ low, high, mid: (low + high) / 2 });
  }
  return out;
}
export const thinInPath = (thin: Zone[], from: number, to: number) => thin.some((z) => z.low < Math.max(from, to) && z.high > Math.min(from, to));

// ---- signals ----
export type Setup = "Box" | "Gap Fill" | "Get Money" | "Blind Man";
export const SETUPS: Setup[] = ["Box", "Gap Fill", "Get Money", "Blind Man"];
/** The setups the scan produces with the timeframes in use: Gap Fill is a 15-minute setup. */
export const ACTIVE_SETUPS: Setup[] = SETUPS.filter((x) => x !== "Gap Fill" || MATTY_CONFIG.setupTfs.includes("15m"));
export type Status = "TRIGGERED" | "READY" | "WATCH";
export type Side = "Calls" | "Puts";
export type Flow = "Yes" | "No" | "Unavailable";
export type Signal = {
  ticker: string; setup: Setup; tf: Tf; status: Status; side: Side;
  zoneLow: number; zoneHigh: number; touches: number;
  trigger: number; stop: number; premiumStop: string; t1: number | null; t2: number | null;
  thin: boolean; flow: Flow; reason: string; detail: string; risk: number;
  /** Candles for the chart; only kept on fired signals. */
  bars: Candle[]; chartTf: Tf;
  /** Time of the first candle of the zone on the chart (a box starts where its range starts). */
  zoneFrom?: number;
  boxBars?: number;
  boxHeight?: number;
  /** The timeframe whose closing candle is the entry (the box's own, 15m for a gap, 1H for a fade, 5m for a sweep). */
  confirmTf: Tf;
  /** Get Money: the huge candle (or burst) being faded, for the chart. */
  impulse?: { from: number; to: number; low: number; high: number };
  /** Price has already run past this setup (Target 1 reached, or through a trapped level with no fresh close): listed as "already moved", never as a level still to wait for. */
  late?: boolean;
};
type Draft = Omit<Signal, "premiumStop" | "thin" | "flow" | "risk">;
function finish(d: Draft, thin: Zone[], cfg: MattyConfig): Signal {
  const swing = d.setup !== "Blind Man" && (d.tf === "M" || d.tf === "W" || d.tf === "D"); // Blind Man is a day trade whatever timeframe its level is from
  return {
    ...d,
    premiumStop: swing ? cfg.premiumStopSwing : cfg.premiumStopDay,
    thin: d.t1 != null && thinInPath(thin, d.trigger, d.t2 ?? d.t1),
    flow: "Unavailable",
    risk: Math.abs(d.trigger - d.stop),
    bars: d.bars.slice(-cfg.chartBars), // every signal keeps its chart, fired or not
  };
}
const px = (n: number) => n.toFixed(2);

// ---- setup 1: box breakout ----
export type Box = { start: number; end: number; top: number; bottom: number; topTests: number; bottomTests: number };
function edgeTests(bars: Bar[], s: number, e: number, edge: number, top: boolean, tol: number, mid: number): number {
  let n = 0, contact = false;
  for (let i = s; i <= e; i++) {
    const b = bars[i];
    if (!b) continue;
    // Confirm a contact only after a later candle closes back toward the middle.
    // A wide candle or several adjacent edge candles cannot rearm their own tap.
    if (contact) {
      if (top ? b.h < edge - tol && b.c <= mid : b.l > edge + tol && b.c >= mid) { n++; contact = false; }
    } else if (top ? b.h >= edge - tol : b.l <= edge + tol) contact = true;
  }
  return n;
}
/** The longest sideways range ending at candle `end` with enough tests of both sides. */
export function findBox(bars: Bar[], end: number, cfg: MattyConfig = MATTY_CONFIG): Box | null {
  const a = atr(bars, cfg.atrPeriod, end + 1);
  for (let len = Math.min(cfg.boxMaxBars, end + 1); len >= cfg.boxMinBars; len--) {
    const s = end - len + 1;
    let top = -Infinity, bottom = Infinity;
    for (let i = s; i <= end; i++) { top = Math.max(top, bars[i]!.h); bottom = Math.min(bottom, bars[i]!.l); }
    const height = top - bottom;
    if (height <= 0 || height > cfg.boxMaxAtr * a) continue;
    const tol = cfg.boxTouchPct * height, mid = (top + bottom) / 2;
    // A trend or a V is not a box: every third of the range has to sit around the middle.
    let sideways = true;
    for (let k = 0; k < 3 && sideways; k++) {
      let hi = -Infinity, lo = Infinity;
      for (let i = s + Math.floor(k * len / 3); i < s + Math.floor((k + 1) * len / 3); i++) { hi = Math.max(hi, bars[i]!.h); lo = Math.min(lo, bars[i]!.l); }
      if (Math.abs((hi + lo) / 2 - mid) > cfg.boxDriftPct * height) sideways = false;
    }
    if (!sideways) continue;
    const topTests = edgeTests(bars, s, end, top, true, tol, mid), bottomTests = edgeTests(bars, s, end, bottom, false, tol, mid);
    if (topTests >= cfg.boxMinTests && bottomTests >= cfg.boxMinTests) return { start: s, end, top, bottom, topTests, bottomTests };
  }
  return null;
}

/** `bars` are closed candles of the box's own timeframe; `m15` closed 15-minute candles for the confirmation note. */
export function boxSignal(ticker: string, tf: "M" | "W" | "D" | "4H" | "1H", bars: Candle[], live: number, m15: Candle[], levels: Level[], thin: Zone[], cfg: MattyConfig = MATTY_CONFIG): Signal | null {
  const n = bars.length;
  const build = (box: Box, long: boolean, status: Status): Signal => {
    const edge = long ? box.top : box.bottom, height = box.top - box.bottom;
    const next = nextLevels(levels.filter((l) => l.major), edge, long);
    const t1 = next[0]?.mid ?? null, t2 = next[1]?.mid ?? null;
    const last15 = m15[m15.length - 1];
    const conf = cfg.setupTfs.includes("15m")
      ? !last15 ? "15m confirmation: no data" : (long ? last15.c > edge : last15.c < edge) ? "15m confirms" : "15m not confirming yet"
      : `${TF_NAME[tf]} close confirms the entry`;
    const word = long ? "above the box top" : "below the box bottom";
    const reason = status === "TRIGGERED" ? `A ${TF_NAME[tf]} candle closed ${word} at ${px(edge)} after ${box.end - box.start + 1} candles sideways.`
      : status === "READY" ? (long ? live > edge : live < edge)
        ? `Price is through the box ${long ? "top" : "bottom"} ${px(edge)} right now. The entry is this ${TF_NAME[tf]} candle closing ${long ? "above" : "below"} it, not before.`
        : `Price is at the box ${long ? "top" : "bottom"} ${px(edge)}; it needs a ${TF_NAME[tf]} candle to close ${long ? "above" : "below"} it.`
      : `${TF_NAME[tf]} box ${px(box.bottom)}–${px(box.top)} is still holding; nearest side is the ${long ? "top" : "bottom"}.`;
    return finish({
      ticker, setup: "Box", tf, status, side: long ? "Calls" : "Puts", zoneLow: box.bottom, zoneHigh: box.top, touches: long ? box.topTests : box.bottomTests,
      trigger: edge, stop: edge, t1, t2, reason, bars, chartTf: tf, confirmTf: tf, zoneFrom: bars[box.start]?.t ?? 0,
      boxBars: box.end - box.start + 1, boxHeight: height,
      detail: `${box.topTests} top bounces · ${box.bottomTests} bottom bounces · ${conf} · stop is a close back inside the box${!next.length ? " · no major target level available" : ""}`,
    }, thin, cfg);
  };
  for (let j = 1; j <= cfg.freshBars && n - 1 - j >= 0; j++) {
    const box = findBox(bars, n - 1 - j, cfg);
    if (!box) continue;
    const after = bars.slice(n - j), first = after[0]!;
    const long = first.c > box.top ? true : first.c < box.bottom ? false : null;
    if (long == null) continue;
    // A close back inside the box cancels the breakout.
    if (after.every((b) => (long ? b.c > box.top : b.c < box.bottom))) return build(box, long, "TRIGGERED");
  }
  const box = findBox(bars, n - 1, cfg);
  if (!box) return null;
  const long = box.top - live <= live - box.bottom;
  // Through the edge inside the candle still forming is the heads-up: the close decides, so it is Ready however far it has run.
  const through = long ? live > box.top : live < box.bottom;
  const near = Math.abs(live - (long ? box.top : box.bottom)) <= cfg.readyAtr * atr(bars, cfg.atrPeriod);
  return build(box, long, through || near ? "READY" : "WATCH");
}

// ---- setup 2: gap fill ----
export type Gap = { low: number; high: number; up: boolean; pct: number; dayT: number; prevClose: number };
/** The newest overnight gap that has not traded back to the prior close. `daily` may end with the session in progress. */
export function findGap(daily: Candle[], cfg: MattyConfig = MATTY_CONFIG): Gap | null {
  for (let i = daily.length - 1; i >= Math.max(1, daily.length - cfg.gapLookbackDays); i--) {
    const prev = daily[i - 1]!.c, open = daily[i]!.o, pct = (open - prev) / prev * 100;
    if (Math.abs(pct) < cfg.gapMinPct) continue;
    const up = pct > 0, since = daily.slice(i);
    const filled = up ? Math.min(...since.map((b) => b.l)) <= prev : Math.max(...since.map((b) => b.h)) >= prev;
    if (!filled) return { low: Math.min(prev, open), high: Math.max(prev, open), up, pct, dayT: daily[i]!.t, prevClose: prev };
  }
  return null;
}
/** A gap up fills downward (puts), a gap down fills upward (calls); only a closed 15-minute candle confirms it. */
export function gapSignal(ticker: string, daily: Candle[], m15: Candle[], live: number, thin: Zone[], cfg: MattyConfig = MATTY_CONFIG): Signal | null {
  const gap = findGap(daily, cfg);
  if (!gap) return null;
  const long = !gap.up;
  const firstI = m15.findIndex((b) => etDay(b.t) === etDay(gap.dayT));
  const first = m15[firstI], last = m15[m15.length - 1];
  // The level standing in front of the fill: the gap day's first 15-minute high (upside fill) or low (downside fill).
  const trigger = first ? (long ? first.h : first.l) : long ? gap.low : gap.high;
  const confirmed = Boolean(first && last && last !== first && (long ? last.c > trigger && live > trigger : last.c < trigger && live < trigger));
  // Before the confirming close: price through the level inside the forming candle, or right at it, is the heads-up.
  const through = Boolean(first && last !== first && (long ? live > trigger : live < trigger));
  const close = Boolean(first) && Math.abs(live - trigger) <= cfg.gapReadyAtr * atr(daily, cfg.atrPeriod);
  const status: Status = confirmed ? "TRIGGERED" : through || close ? "READY" : "WATCH";
  const mid = (gap.low + gap.high) / 2, pastMid = long ? live >= mid : live <= mid;
  const reason = status === "TRIGGERED" ? `A 15m candle closed ${long ? "above" : "below"} ${px(trigger)}, confirming the fill of the ${Math.abs(gap.pct).toFixed(1)}% gap ${gap.up ? "up" : "down"}.`
    : status === "READY" ? `Unfilled ${Math.abs(gap.pct).toFixed(1)}% gap ${gap.up ? "up" : "down"}; price is ${through ? "through" : "at"} ${px(trigger)} now. The entry is a 15m candle closing ${long ? "above" : "below"} it, not before.`
    : `Unfilled ${Math.abs(gap.pct).toFixed(1)}% gap ${gap.up ? "up" : "down"}; it needs a 15m close ${long ? "above" : "below"} ${px(trigger)} before the fill counts.`;
  return finish({
    ticker, setup: "Gap Fill", tf: "15m", status, side: long ? "Calls" : "Puts", zoneLow: gap.low, zoneHigh: gap.high, touches: 0,
    trigger, stop: trigger, t1: pastMid ? gap.prevClose : mid, t2: pastMid ? null : gap.prevClose, reason, bars: m15, chartTf: "15m", confirmTf: "15m",
    detail: `Full fill at ${px(gap.prevClose)} · stop is a 15m close back ${long ? "below" : "above"} ${px(trigger)}`,
  }, thin, cfg);
}

// ---- setup 3: Get Money (impulse fade) ----
export type Impulse = { tf: "M" | "W" | "D"; up: boolean; high: number; low: number; start: number; close: number; t: number; end: number; index: number };
export function findImpulse(bars: Candle[], tf: "M" | "W" | "D", cfg: MattyConfig = MATTY_CONFIG): Impulse | null {
  for (let i = bars.length - 1; i >= Math.max(cfg.atrPeriod, bars.length - cfg.impulseLookback[tf]); i--) {
    const b = bars[i]!, range = b.h - b.l;
    const med = median(bars.slice(Math.max(0, i - cfg.impulseMedianLookback), i).map((x) => x.h - x.l));
    if (range >= cfg.impulseAtrMult * atr(bars, cfg.atrPeriod, i) && range >= cfg.impulseMedianMult * med && Math.abs(b.c - b.o) >= cfg.impulseBodyPct * range) {
      return { tf, up: b.c > b.o, high: b.h, low: b.l, start: b.o, close: b.c, t: b.t, end: b.end, index: i };
    }
    // A burst: a few candles in a row the same way that together travel abnormally far (his ARM example ran for two weeks).
    const up = b.c > b.o;
    let hi = b.h, lo = b.l;
    for (let k = 1; k < cfg.impulseBurstBars && i - k >= cfg.atrPeriod; k++) {
      const f = bars[i - k]!;
      if (f.c > f.o !== up) break;
      hi = Math.max(hi, f.h); lo = Math.min(lo, f.l);
      const a = atr(bars, cfg.atrPeriod, i - k);
      if (hi - lo >= cfg.impulseBurstAtr * a && Math.abs(b.c - f.o) >= cfg.impulseBodyPct * (hi - lo)) {
        return { tf, up, high: hi, low: lo, start: f.o, close: b.c, t: f.t, end: b.end, index: i };
      }
    }
  }
  return null;
}
/**
 * A fade, never a breakout: impulse up looks for puts, impulse down for calls. `bars` are closed
 * candles of the impulse's timeframe, `daily` closed daily candles (trapped levels), `confirm` closed
 * candles of the confirmation timeframe.
 */
export function getMoneySignal(ticker: string, tf: "M" | "W" | "D", bars: Candle[], daily: Candle[], confirm: Candle[], confirmTf: Tf, live: number, thin: Zone[], cfg: MattyConfig = MATTY_CONFIG): Signal | null {
  const imp = findImpulse(bars, tf, cfg);
  if (!imp) return null;
  const s = imp.up ? 1 : -1; // prices are mirrored for a down impulse, so the logic below reads as "impulse up, fade down"
  const ext = s * (imp.up ? imp.high : imp.low), start = s * imp.start;
  if (bars.slice(imp.index + 1).some((b) => s * b.c > ext)) return null; // closed beyond the extreme: the fade is invalid
  if (s * live <= start) return null; // already filled back to where it started
  const before = daily.filter((b) => b.t < imp.t).slice(-cfg.trappedLookbackDays);
  const inside = pivots(before, cfg.pivotSpan).filter((p) => p.price > imp.low && p.price < imp.high);
  const trapped = cluster(inside, cfg.zoneAtr * atr(before, cfg.atrPeriod)).filter((z) => z.touches >= cfg.trappedMinTouches).sort((a, b) => s * b.mid - s * a.mid);
  const first = trapped[0];
  if (!first) return null;
  const fLow = imp.up ? first.low : -first.high, fHigh = imp.up ? first.high : -first.low;
  const after = confirm.filter((b) => b.t >= imp.end);
  let fired = Boolean(after.length === 1 && after[0] && s * imp.close >= fLow && s * after[0].c < fLow);
  for (let k = Math.max(1, after.length - cfg.freshBars); k < after.length; k++) if (s * after[k]!.c < fLow && s * after[k - 1]!.c >= fLow) fired = true;
  const ready = cfg.readyAtr * atr(daily, cfg.atrPeriod), v = s * live;
  // A fade that price has taken back (back through the whole trapped level) is no longer fired.
  const status: Status = fired && v <= fHigh ? "TRIGGERED" : v <= fHigh + ready && v >= fLow - ready ? "READY" : "WATCH";
  const rest = trapped.slice(1).filter((z) => s * z.mid > start);
  const levelText = `${px(first.low)}–${px(first.high)}`, dir = imp.up ? "up" : "down", through = imp.up ? "below" : "above";
  const reason = status === "TRIGGERED" ? `After a huge ${TF_NAME[tf]} candle ${dir}, a ${TF_NAME[confirmTf]} candle closed ${through} the first trapped level ${levelText} — fade it.`
    : status === "READY" ? `Huge ${TF_NAME[tf]} candle ${dir}; price is back at the first trapped level ${levelText} and needs a ${TF_NAME[confirmTf]} close ${through} it.`
    : v > fHigh ? `Huge ${TF_NAME[tf]} candle ${dir}; price is still stretched, waiting for a pullback to the first trapped level ${levelText}.`
    : `Huge ${TF_NAME[tf]} candle ${dir}; price is already ${through} the first trapped level ${levelText} — do not chase.`;
  return finish({
    ticker, setup: "Get Money", tf, status, side: imp.up ? "Puts" : "Calls", zoneLow: first.low, zoneHigh: first.high, touches: first.touches,
    trigger: s * fLow, stop: s * ext, t1: rest[0]?.mid ?? imp.start, t2: rest[0] ? rest[1]?.mid ?? imp.start : null, reason, bars, chartTf: tf, confirmTf,
    impulse: { from: imp.t, to: imp.end, low: imp.low, high: imp.high },
    // Through the trapped level with no fresh close: the fade already happened.
    ...(status === "WATCH" && v < fLow ? { late: true } : {}),
    detail: `Fade only · impulse ${px(imp.low)}–${px(imp.high)}, started ${px(imp.start)} · stop is a close ${imp.up ? "above" : "below"} ${px(s * ext)}`,
  }, thin, cfg);
}

// ---- setup 4: Blind Man (liquidity sweep) ----
type Sweep = { status: "TRIGGERED" | "READY"; ext: number; entryI: number; entry: number; variant: string };
/** Long-side logic on one session of 5-minute candles; shorts pass mirrored prices. */
function sweepLong(ses: Bar[], lo: number, mid: number, hi: number, buf: number, cfg: MattyConfig): Sweep | null {
  let found: Sweep | null = null;
  for (let i = 0; i < ses.length; i++) {
    const b = ses[i]!, prevC = i > 0 ? ses[i - 1]!.c : b.o;
    if (!(b.l < lo - buf && prevC > lo)) continue; // a wick through the zone, coming from the right side of it
    let ext = b.l, snap = -1;
    const lim = Math.min(ses.length - 1, i + cfg.sweepMaxBars - 1);
    for (let j = i; j <= lim; j++) { ext = Math.min(ext, ses[j]!.l); if (ses[j]!.c > hi) { snap = j; break; } }
    if (snap < 0) {
      // Still beyond the level: waiting for the snap-back, or (too long) a real break, not a sweep.
      found = lim === ses.length - 1 ? { status: "READY", ext, entryI: lim, entry: mid, variant: "" } : null;
      i = lim;
      continue;
    }
    let entryI = snap, variant = "Snap-back close", dead = false;
    const fvgs: { at: number; bottom: number; top: number }[] = [];
    for (let k = snap + 1; k < ses.length; k++) {
      const x = ses[k]!;
      if (x.l < ext || x.c <= lo) { dead = true; break; }
      // Later entries must come soon after the snap-back; a move long after the sweep is a different trade.
      const soon = k - snap <= cfg.sweepEntryBars;
      if (soon && x.l <= hi + buf && x.c > hi) { entryI = k; variant = "Retest hold"; }
      if (soon && fvgs.some((f) => f.at < k && x.l <= f.top && x.l >= f.bottom && x.c > f.top)) { entryI = k; variant = "FVG retest (higher low)"; }
      const c1 = ses[k - 2];
      if (k - 2 >= i && c1 && c1.h < x.l && c1.h > ext) fvgs.push({ at: k, bottom: c1.h, top: x.l });
    }
    found = dead ? null : { status: "TRIGGERED", ext, entryI, entry: ses[entryI]!.c, variant };
  }
  if (found?.status === "TRIGGERED" && ses.length - 1 - found.entryI >= cfg.blindFreshBars) return null; // too old to take: do not chase
  return found;
}
/** The levels a sweep is read against: trade-grade, from Monthly, Weekly, Daily and 4H. */
export const blindLevels = (levels: readonly Level[]) => levels.filter((l) => l.major && (l.tf === "M" || l.tf === "W" || l.tf === "D" || l.tf === "4H"));
/** Levels come from Monthly, Weekly, Daily and 4H; `m5` are closed regular-session 5-minute candles. No sweep = no trade. */
export function blindManSignal(ticker: string, levels: Level[], m5: Candle[], live: number, dayAtr: number, thin: Zone[], cfg: MattyConfig = MATTY_CONFIG): Signal | null {
  const majors = blindLevels(levels);
  const lastBar = m5[m5.length - 1];
  if (!lastBar || !majors.length) return null;
  const ses = m5.filter((b) => etDay(b.t) === etDay(lastBar.t));
  const a5 = atr(m5, cfg.atrPeriod), buf = cfg.sweepAtr * a5;
  const sesHigh = Math.max(...ses.map((b) => b.h)), sesLow = Math.min(...ses.map((b) => b.l));
  let best: { lv: Level; long: boolean; sw: Sweep } | null = null;
  for (const lv of majors) for (const long of [true, false]) {
    const sw = long ? sweepLong(ses, lv.low, lv.mid, lv.high, buf, cfg)
      : sweepLong(ses.map((b) => ({ t: b.t, o: -b.o, h: -b.l, l: -b.h, c: -b.c })), -lv.high, -lv.mid, -lv.low, buf, cfg);
    if (!sw) continue;
    const fixed = long ? sw : { ...sw, ext: -sw.ext, entry: -sw.entry };
    if (!best || Number(fixed.status === "TRIGGERED") - Number(best.sw.status === "TRIGGERED") > 0 || (fixed.status === best.sw.status && fixed.entryI > best.sw.entryI)) best = { lv, long, sw: fixed };
  }
  const common = (lv: Level, long: boolean) => ({ ticker, setup: "Blind Man" as const, tf: lv.tf, side: (long ? "Calls" : "Puts") as Side, zoneLow: lv.low, zoneHigh: lv.high, touches: lv.touches, bars: ses, chartTf: "5m" as const, confirmTf: "5m" as const });
  const targets = (from: number, long: boolean) => {
    const far = long ? sesHigh : sesLow, useFar = long ? far > from : far < from;
    const next = nextLevels(levels, useFar ? far : from, long);
    return useFar ? { t1: far, t2: next[0]?.mid ?? null } : { t1: next[0]?.mid ?? null, t2: next[1]?.mid ?? null };
  };
  if (best) {
    const { lv, long, sw } = best, sign = long ? 1 : -1;
    const stop = sw.ext - sign * cfg.sweepStopAtr * a5, zone = `${px(lv.low)}–${px(lv.high)}`;
    const fired = sw.status === "TRIGGERED" && (long ? live > lv.high && live > stop : live < lv.low && live < stop);
    return finish({
      ...common(lv, long), status: fired ? "TRIGGERED" : "READY", trigger: sw.entry, stop, ...targets(sw.entry, long),
      reason: fired ? `Price wicked ${long ? "under" : "over"} the ${TF_NAME[lv.tf]} level ${zone}, grabbed the stops and a 5m candle closed back ${long ? "above" : "below"} it.`
        : `Price is wicking ${long ? "under" : "over"} the ${TF_NAME[lv.tf]} level ${zone}; it needs a 5m close back ${long ? "above" : "below"} ${px(long ? lv.high : lv.low)}.`,
      detail: fired ? `${sw.variant} on the 5m · risk ${px(Math.abs(sw.entry - stop))} per share · stop just past the wick at ${px(stop)}` : `Sweep in progress · stop would sit just past the wick at ${px(stop)}`,
    }, thin, cfg);
  }
  const dist = (l: Level) => (live > l.high ? live - l.high : live < l.low ? l.low - live : -1);
  const near = majors.filter((l) => dist(l) >= 0 && dist(l) <= cfg.blindWatchAtr * dayAtr).sort((a, b) => dist(a) - dist(b))[0];
  if (!near) return null;
  const long = live > near.high;
  return finish({
    ...common(near, long), status: "WATCH", trigger: near.mid, stop: long ? near.low : near.high, ...targets(live, long),
    reason: `Price is near the ${TF_NAME[near.tf]} level ${px(near.low)}–${px(near.high)}; no sweep yet, so no trade.`,
    detail: `Needs a wick ${long ? "under" : "over"} the level and a 5m close back ${long ? "above" : "below"} it`,
  }, thin, cfg);
}

// ---- options flow (ranking only) ----
export type FlowOrder = { ticker: string; premium: number; atAsk: boolean; otm: boolean; singleLeg: boolean; dte: number; etfOrIndex: boolean; dividendStock: boolean };
export const flowQualifies = (o: FlowOrder, cfg: MattyConfig = MATTY_CONFIG) => o.premium >= cfg.flowPremium && o.atAsk && o.otm && o.singleLeg && o.dte <= cfg.flowMaxDte && !o.etfOrIndex && !o.dividendStock;
/** Flow never creates a signal: it only marks existing ones, and tickers with flow but no level setup go to a separate list. */
export function applyFlow(signals: Signal[], orders: FlowOrder[], cfg: MattyConfig = MATTY_CONFIG): { signals: Signal[]; flowOnly: string[] } {
  const hot = new Set(orders.filter((o) => flowQualifies(o, cfg)).map((o) => o.ticker));
  const have = new Set(signals.map((s) => s.ticker));
  return { signals: signals.map((s) => ({ ...s, flow: hot.has(s.ticker) ? "Yes" : "No" })), flowOnly: [...hot].filter((t) => !have.has(t)) };
}

// ---- ranking, plan, scan ----
const STATUS_RANK: Record<Status, number> = { TRIGGERED: 0, READY: 1, WATCH: 2 };
const rewardRisk = (s: Signal) => (s.t1 == null ? 0 : Math.abs(s.t1 - s.trigger) / Math.max(s.risk, 0.001 * s.trigger));
export function rankSignals(list: Signal[], cfg: MattyConfig = MATTY_CONFIG): Signal[] {
  return list.slice().sort((a, b) =>
    STATUS_RANK[a.status] - STATUS_RANK[b.status] || TF_RANK[b.tf] - TF_RANK[a.tf]
    || Number(b.touches >= cfg.majorTouches) - Number(a.touches >= cfg.majorTouches)
    || Number(b.flow === "Yes") - Number(a.flow === "Yes") || Number(b.thin) - Number(a.thin)
    || (a.setup === "Box" && b.setup === "Box" ? (b.boxBars ?? 0) - (a.boxBars ?? 0) || (b.boxHeight ?? 0) - (a.boxHeight ?? 0) : 0)
    || rewardRisk(b) - rewardRisk(a));
}

export type Plan = { ticker: string; price: number; above: Level | null; below: Level | null; callsTarget: number | null; putsTarget: number | null; /** The stock's usual daily range (ATR), for the contract length. */ dayAtr: number; status: Record<Setup, Status | null> };
export type ScanResult = { signals: Signal[]; plan: Plan; levels: Level[]; thin: Zone[] };

/** Use the newest available regular-session quote; an older 5m feed must not override a newer hourly quote. */
export function latestPrice(daily: Bar[], hourly: Bar[], fiveMinute: Bar[]): number {
  const candidates = [daily.at(-1), regular(hourly).at(-1), regular(fiveMinute).at(-1)].filter((b): b is Bar => b !== undefined);
  return candidates.reduce<Bar | undefined>((latest, b) => !latest || b.t >= latest.t ? b : latest, undefined)?.c ?? NaN;
}

/** An entry whose first target price has already reached has nothing left to take: it is marked `late` (the page lists it under "already moved"), never Fired. */
export function noChase(signals: Signal[], live: number): Signal[] {
  for (const s of signals) {
    if (s.status !== "TRIGGERED" || s.t1 == null || !Number.isFinite(live)) continue;
    if (s.side === "Calls" ? live >= s.t1 : live <= s.t1) { s.status = "WATCH"; s.late = true; s.reason = `Target 1 ${px(s.t1)} is already reached — too late to enter. ${s.reason}`; }
  }
  return signals;
}

/** `dailyRaw` are exchange daily bars; `hourlyRaw` and `m5Raw` may include extended hours (they are cut to the regular session). */
export function scanTicker(ticker: string, dailyRaw: Bar[], hourlyRaw: Bar[], m5Raw: Bar[], now: number, cfg: MattyConfig = MATTY_CONFIG, liveNow?: number): ScanResult {
  const dAll = toDaily(dailyRaw), d = closedAt(dAll, now), w = closedAt(toWeekly(dAll), now), m = closedAt(toMonthly(dAll), now);
  const hAll = withEnd(regular(hourlyRaw), 3600), h1 = closedAt(hAll, now), h4 = closedAt(to4H(hAll), now);
  const m5 = closedAt(withEnd(regular(m5Raw), 300), now), m15 = closedAt(to15m(m5), now);
  // A fresher quote than the candle feeds (the page's one-minute refresh) is the price; candles still decide every close.
  const live = liveNow != null && Number.isFinite(liveNow) ? liveNow : latestPrice(dailyRaw, hourlyRaw, m5Raw);
  const on = (tf: "1H" | "15m") => cfg.setupTfs.includes(tf);
  const levels = mergeLevels([...findLevels(m, "M", cfg), ...findLevels(w, "W", cfg), ...findLevels(d, "D", cfg), ...findLevels(h4, "4H", cfg), ...(on("1H") ? findLevels(h1, "1H", cfg) : [])]);
  const thin = thinZones(d, cfg);
  const signals = [
    boxSignal(ticker, "M", m, live, m15, levels, thin, cfg), boxSignal(ticker, "W", w, live, m15, levels, thin, cfg), boxSignal(ticker, "D", d, live, m15, levels, thin, cfg), boxSignal(ticker, "4H", h4, live, m15, levels, thin, cfg), on("1H") ? boxSignal(ticker, "1H", h1, live, m15, levels, thin, cfg) : null,
    on("15m") ? gapSignal(ticker, dAll, m15, live, thin, cfg) : null,
    getMoneySignal(ticker, "M", m, d, on("1H") ? h1 : h4, on("1H") ? "1H" : "4H", live, thin, cfg),
    // The fade is confirmed on the lowest timeframe in use: the 4H close once the 1H is out.
    ...[on("1H") ? ([h1, "1H"] as const) : ([h4, "4H"] as const)].map(([confirm, tf]) => getMoneySignal(ticker, "W", w, d, confirm, tf, live, thin, cfg) ?? getMoneySignal(ticker, "D", d, d, confirm, tf, live, thin, cfg)),
    blindManSignal(ticker, levels, m5, live, atr(d, cfg.atrPeriod), thin, cfg),
  ].filter((s): s is Signal => s !== null);
  noChase(signals, live);
  const majorLevels = levels.filter((l) => l.major);
  const above = nextLevels(majorLevels, live, true)[0] ?? null, below = nextLevels(majorLevels, live, false)[0] ?? null;
  const best = (setup: Setup) => rankSignals(signals.filter((s) => s.setup === setup), cfg)[0]?.status ?? null;
  return {
    signals, levels, thin,
    plan: {
      ticker, price: live, above, below, dayAtr: atr(d, cfg.atrPeriod),
      callsTarget: above ? nextLevels(majorLevels, above.high, true)[0]?.mid ?? null : null,
      putsTarget: below ? nextLevels(majorLevels, below.low, false)[0]?.mid ?? null : null,
      status: { Box: best("Box"), "Gap Fill": best("Gap Fill"), "Get Money": best("Get Money"), "Blind Man": best("Blind Man") },
    },
  };
}

const cell = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;
export function signalsToCsv(list: Signal[]): string {
  const head = ["Ticker", "Setup", "Timeframe", "Status", "Side", "Level zone low", "Level zone high", "Touch count", "Trigger price", "Stop price (level)", "Premium stop %", "Target 1", "Target 2 (runner)", "Thin zone in path?", "Flow-confirmed?", "Gamma/magnet note", "Reason"];
  const rows = list.map((s) => [s.ticker, s.setup, TF_NAME[s.tf], s.status, s.side, px(s.zoneLow), px(s.zoneHigh), s.touches, px(s.trigger), px(s.stop), s.premiumStop, s.t1 == null ? "" : px(s.t1), s.t2 == null ? "" : px(s.t2), s.thin ? "Yes" : "No", s.flow, "UNAVAILABLE", `${s.reason} ${s.detail}`]);
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
}
