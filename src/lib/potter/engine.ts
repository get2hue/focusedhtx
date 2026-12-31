// PotterBox scanner: naked price structure only (boxes, cost basis, empty space). It finds and
// classifies setups; it never places trades. Signals use closed candles only (no lookahead).
import { POTTER_CONFIG, type PotterConfig } from "./config";

export type Bar = { t: number; o: number; h: number; l: number; c: number };
export type TfBar = Bar & { end: number };
export const TFS = ["M", "W", "3D", "24H", "12H", "8H", "4H", "2H", "1H", "45m", "30m", "15m", "5m"] as const;
export type Tf = (typeof TFS)[number];
export const TF_NAME: Record<Tf, string> = { M: "Monthly", W: "Weekly", "3D": "3 Day", "24H": "24H", "12H": "12H", "8H": "8H", "4H": "4H", "2H": "2H", "1H": "1H", "45m": "45m", "30m": "30m", "15m": "15m", "5m": "5m" };
const TF_SEC: Record<Tf, number> = { M: 2678400, W: 604800, "3D": 259200, "24H": 86400, "12H": 43200, "8H": 28800, "4H": 14400, "2H": 7200, "1H": 3600, "45m": 2700, "30m": 1800, "15m": 900, "5m": 300 };
/** Timeframes built from the hourly feed; the rest come from the 5-minute feed. */
export const HOURLY_TFS: Tf[] = ["W", "3D", "24H", "12H", "8H", "4H", "2H", "1H"];

/** US Eastern offset from UTC in seconds (daylight time: 2nd Sunday of March to 1st Sunday of November). */
export function etOffsetSec(t: number): number {
  // Called for every bar of every timeframe: the last year's daylight-time window is remembered so
  // no dates are built per bar.
  if (t < dst.from || t >= dst.to) {
    const y = new Date(t * 1000).getUTCFullYear();
    const nthSunday = (month: number, n: number) => 1 + ((7 - new Date(Date.UTC(y, month, 1)).getUTCDay()) % 7) + (n - 1) * 7;
    dst = { from: Date.UTC(y, 0, 1) / 1000, to: Date.UTC(y + 1, 0, 1) / 1000, start: Date.UTC(y, 2, nthSunday(2, 2), 7) / 1000, end: Date.UTC(y, 10, nthSunday(10, 1), 6) / 1000 };
  }
  return t >= dst.start && t < dst.end ? -4 * 3600 : -5 * 3600;
}
let dst = { from: 0, to: 0, start: 0, end: 0 };
export function etMinuteOfDay(t: number): number {
  const local = t + etOffsetSec(t);
  return Math.floor((((local % 86400) + 86400) % 86400) / 60);
}

function bucket(t: number, tf: Tf): { key: number; end: number } {
  const off = etOffsetSec(t);
  const local = t + off;
  if (tf === "M") {
    // Yahoo monthly timestamps identify the UTC calendar month (sometimes midnight UTC).
    // The candle closes when the next month starts in New York.
    const d = new Date(t * 1000), y = d.getUTCFullYear(), m = d.getUTCMonth();
    const next = Date.UTC(y, m + 1, 1, 12) / 1000;
    return { key: y * 12 + m, end: Date.UTC(y, m + 1, 1) / 1000 - etOffsetSec(next) };
  }
  if (tf === "W") {
    const k = Math.floor((Math.floor(local / 86400) + 3) / 7); // Monday to Sunday
    return { key: k, end: ((k + 1) * 7 - 3) * 86400 - 2 * 86400 - 4 * 3600 - off }; // Friday 20:00 ET
  }
  if (tf === "3D") {
    // Three trading days per candle, counted in weekdays from a fixed start so a candle never regroups as days pass.
    const day = Math.floor(local / 86400), week = Math.floor((day + 3) / 7);
    const k = Math.floor((week * 5 + Math.min(day + 3 - week * 7, 4)) / 3), lastWd = k * 3 + 2;
    return { key: k, end: (Math.floor(lastWd / 5) * 7 + (lastWd % 5) - 3) * 86400 + 20 * 3600 - off }; // its third day, 20:00 ET
  }
  if (tf === "24H") {
    const day = Math.floor(local / 86400); // anchored to midnight ET
    return { key: day, end: day * 86400 + 20 * 3600 - off }; // after-hours ends 20:00 ET
  }
  const sec = TF_SEC[tf];
  if (sec >= 3600 || tf === "45m") {
    const k = Math.floor(local / sec);
    return { key: k, end: (k + 1) * sec - off };
  }
  const k = Math.floor(t / sec);
  return { key: k, end: (k + 1) * sec };
}

/** Builds candles of one timeframe from smaller bars (extended hours included). */
export function aggregate(src: Bar[], tf: Tf): TfBar[] {
  const out: TfBar[] = [];
  let key = NaN;
  for (const b of src) {
    const k = bucket(b.t, tf);
    const last = out[out.length - 1];
    if (last && k.key === key) {
      if (b.h > last.h) last.h = b.h;
      if (b.l < last.l) last.l = b.l;
      last.c = b.c;
    } else {
      key = k.key;
      out.push({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, end: k.end });
    }
  }
  return out;
}

/**
 * The hourly feed starts its regular-session bars at :30 (09:30, 10:30…), so candles built from it are cut half
 * an hour off a charting platform's (09:00, 10:00…). Where half-hour bars exist they replace the hourly ones;
 * older history keeps the hourly bars.
 */
export function withHalfHours(hourly: Bar[], halfHours: Bar[]): Bar[] {
  const from = halfHours[0]?.t;
  return from == null ? hourly : [...hourly.filter((b) => b.t < from), ...halfHours];
}

/**
 * Before and after the regular session the feed reports single quotes with no range (open = high = low = close)
 * that never traded on the user's charting platform. One print is not a candle: they are left out.
 */
export function dropThinPrints(src: Bar[]): Bar[] {
  return src.filter((b) => {
    if (b.h !== b.l || b.o !== b.c) return true;
    const m = etMinuteOfDay(b.t);
    return m >= 570 && m < 960;
  });
}

const median = (a: number[]) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)]! : NaN; };

/**
 * Extended-hours feeds carry stray prints. A price far from the candles on BOTH sides of it is a bad
 * print, not a move (a real gap stays at the new level), so it is pulled back; the same for a wick far
 * beyond its own body. Outside the regular session, where one odd print is a whole candle's high or
 * close, the bar is held to a tighter limit. The single quotes `dropThinPrints` leaves out are still
 * read here as neighbours: they are often the only later price that shows a print was stray.
 */
export function despike(src: Bar[]): Bar[] {
  const rets: number[] = [];
  for (let i = 1; i < src.length; i++) rets.push(Math.abs(src[i]!.c / src[i - 1]!.c - 1));
  const typical = median(rets) || 0;
  const thr = Math.min(0.06, Math.max(0.01, 8 * typical));
  const thin = Math.min(thr, Math.max(0.004, 4 * typical));
  const out = src.map((b) => ({ ...b }));
  // Median close of bars [from, to) — at most three — without building arrays for every bar.
  const med = (list: Bar[], from: number, to: number) => {
    const lo = Math.max(0, from), hi = Math.min(list.length, to), n = hi - lo;
    if (n <= 0) return NaN;
    const x = list[lo]!.c;
    if (n === 1) return x;
    const y = list[lo + 1]!.c;
    if (n === 2) return Math.max(x, y);
    const z = list[lo + 2]!.c;
    return Math.max(Math.min(x, y), Math.min(Math.max(x, y), z));
  };
  for (let i = 0; i < out.length; i++) {
    const b = out[i]!;
    const m = etMinuteOfDay(b.t);
    const lim = m >= 570 && m < 960 ? thr : thin;
    const before = med(out, i - 3, i), after = med(src, i + 1, i + 4);
    const off = (v: number) => Number.isFinite(before) && Number.isFinite(after) && Math.abs(v / before - 1) > lim && Math.abs(v / after - 1) > lim;
    if (off(b.c)) b.c = before;
    if (off(b.o)) b.o = before;
    const hi = Math.max(b.o, b.c), lo = Math.min(b.o, b.c);
    // In the session a wick far past its body is stray; outside it, only one the candles on both sides never reached.
    const lone = (v: number) => m >= 570 && m < 960 || (Number.isFinite(before) && Number.isFinite(after) && Math.abs(v / before - 1) > lim && Math.abs(v / after - 1) > lim);
    if ((b.h > hi * (1 + lim) && lone(b.h)) || b.h < hi) b.h = hi;
    if ((b.l < lo * (1 - lim) && lone(b.l)) || b.l > lo) b.l = lo;
  }
  return out;
}

/** The feed's bars with stray prints pulled back and the untraded single quotes left out. */
export function cleanBars(all: Bar[]): Bar[] {
  return dropThinPrints(despike(all));
}

export function atrSeries(bars: Bar[], period: number): number[] {
  const out: number[] = [];
  let atr = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    const pc = i > 0 ? bars[i - 1]!.c : b.o;
    const tr = Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc));
    atr = i === 0 ? tr : i < period ? (atr * i + tr) / (i + 1) : (atr * (period - 1) + tr) / period;
    out.push(atr);
  }
  return out;
}

const bodyHi = (b: Bar) => Math.max(b.o, b.c);
const bodyLo = (b: Bar) => Math.min(b.o, b.c);

export type Swing = { i: number; kind: "H" | "L"; body: number; wick: number; /** The wave still forming. */ live?: boolean };

/** Waves: a swing is confirmed once price reverses by `swingAtr` ATRs; the wave still forming is added last. */
export function findSwings(bars: Bar[], atr: number[], cfg: PotterConfig = POTTER_CONFIG): Swing[] {
  const out: Swing[] = [];
  if (bars.length < 3) return out;
  const push = (i: number, kind: "H" | "L") => {
    const b = bars[i]!;
    out.push({ i, kind, body: kind === "H" ? bodyHi(b) : bodyLo(b), wick: kind === "H" ? b.h : b.l });
  };
  const argExt = (from: number, to: number, kind: "H" | "L") => {
    let best = from;
    for (let j = from; j <= to; j++) {
      if (kind === "H" ? bodyHi(bars[j]!) > bodyHi(bars[best]!) : bodyLo(bars[j]!) < bodyLo(bars[best]!)) best = j;
    }
    return best;
  };
  let dir = 0, hi = 0, lo = 0;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i]!;
    const thr = cfg.swingAtr * atr[i]!;
    if (dir >= 0 && bodyHi(b) > bodyHi(bars[hi]!)) hi = i;
    if (dir <= 0 && bodyLo(b) < bodyLo(bars[lo]!)) lo = i;
    if (dir >= 0 && hi < i && bodyHi(bars[hi]!) - bodyLo(b) >= thr) {
      push(hi, "H"); dir = -1; lo = argExt(hi + 1, i, "L");
    } else if (dir <= 0 && lo < i && bodyHi(b) - bodyLo(bars[lo]!) >= thr) {
      push(lo, "L"); dir = 1; hi = argExt(lo + 1, i, "H");
    }
  }
  if (dir > 0) push(hi, "H");
  else if (dir < 0) push(lo, "L");
  if (dir !== 0) out[out.length - 1]!.live = true;
  return out;
}

export type Structure = {
  kind: "BOX" | "RANGE";
  top: number; floor: number; cb: number; height: number;
  topTouches: number; floorTouches: number;
  /** Every bounce off the top ("H") and the floor ("L"), in time order, for the chart. */
  contacts: { i: number; kind: "H" | "L"; price: number }[];
  quality: "CLEAN" | "DIRTY";
  startI: number; lastContactI: number; lastContact: "H" | "L";
  atr: number;
  /** in = price still inside; out = closed outside; back = broke out and came back in. */
  phase: "in" | "out" | "back";
  brokeDir: 0 | 1 | -1;
  breakI: number; reenterI: number;
  /** Punched clean through: no entries, levels only. */
  isVoid: boolean;
  /** After coming back in: has price closed on the far side of cost basis from where it re-entered? */
  retested: boolean;
  extremeAfterBreak: number;
  endI: number;
  /** The fast move that led into the consolidation and left empty space behind it; a box always has one. */
  impulse: Impulse | null;
  /** Why a RANGE is not a box: too few bounces, too short a consolidation, or no clear move in front of it (the Box map words it). */
  rejected?: "bounces" | "duration" | "impulse";
};
export type Impulse = { fromI: number; toI: number; dir: 1 | -1; from: number; to: number; /** Size of the move in ATRs (measured before it began). */ atrs: number;
  /** Share of the empty space (box wall to where the move began) that price has traded back into since; 0 = untouched. */
  filled: number };

/**
 * The impulse that led into a consolidation starting at `startI`: a clear one-way move (a run of at most
 * `impulseBars` candles with no opposing candle among them) of at least `impulseAtr` ATRs, ending within
 * `impulseLookback` candles before it. With `box`, the move must come from outside the box and end at it,
 * and the part of it outside the box (the empty space it left) must be at least `minSpaceHeights` box
 * heights: a candle that is mostly the box itself is not an impulse.
 */
export function findImpulse(bars: Bar[], atr: number[], startI: number, cfg: PotterConfig = POTTER_CONFIG, box?: { top: number; floor: number }): Impulse | null {
  let best: Impulse | null = null;
  for (let j = Math.min(startI, bars.length - 1); j >= Math.max(1, startI - cfg.impulseLookback); j--) {
    const dir = bars[j]!.c > bars[j]!.o ? 1 : bars[j]!.c < bars[j]!.o ? -1 : 0;
    if (!dir) continue;
    let opposed = 0, here: Impulse | null = null;
    for (let i = j; i > j - cfg.impulseBars && i >= 1; i--) {
      const body = dir * (bars[i]!.c - bars[i]!.o);
      // A clear one-way move: the candles against it give back only a small part of it.
      if (body < 0) { opposed -= body; continue; }
      const from = bars[i]!.o, to = bars[j]!.c, base = atr[i - 1]!;
      if (opposed > cfg.impulseOpposePct * dir * (to - from)) continue;
      const atrs = base > 0 ? Math.abs(to - from) / base : 0;
      if (atrs < cfg.impulseAtr) continue;
      if (box) {
        const space = dir < 0 ? from - box.top : box.floor - from;
        const reaches = dir < 0 ? to <= box.top + 0.25 * base : to >= box.floor - 0.25 * base;
        if (!reaches || space < cfg.minSpaceHeights * (box.top - box.floor)) continue;
      }
      if (!here || atrs > here.atrs) here = { fromI: i, toI: j, dir, from, to, atrs, filled: 0 };
    }
    // The most recent empty space is the one the box sits in front of: the first clear move found
    // walking back from the box wins over a bigger, older one.
    if (here && (cfg.recentSpace || !best || here.atrs > best.atrs)) best = here;
    if (best && cfg.recentSpace) break;
  }
  // The move began where its candles started going one way, which can be further back than the run measured.
  if (best) {
    let i = best.fromI;
    while (i > 1 && best.dir * (bars[i - 1]!.c - bars[i - 1]!.o) > 0) i--;
    best = { ...best, fromI: i, from: bars[i]!.o };
  }
  return best;
}

/** Follows price after a structure's last bounce: still inside, closed out, back in, or punched through. */
function trackBreak(st: Structure, bars: Bar[], cfg: PotterConfig): void {
  const { top, floor } = st, buf = cfg.breakAtr * st.atr;
  for (let i = st.lastContactI + 1; i < bars.length && !st.isVoid; i++) {
    const bar = bars[i]!;
    const pos = bar.c > top + buf ? 1 : bar.c < floor - buf ? -1 : 0;
    if (st.phase === "in") {
      if (pos !== 0) { st.phase = "out"; st.brokeDir = pos; st.breakI = i; st.extremeAfterBreak = pos > 0 ? bar.h : bar.l; } else st.endI = i;
    } else {
      if (st.brokeDir > 0 ? bar.h > st.extremeAfterBreak : bar.l < st.extremeAfterBreak) st.extremeAfterBreak = st.brokeDir > 0 ? bar.h : bar.l;
      if (pos === -st.brokeDir) st.isVoid = true;
      else if (st.phase === "out" && pos === 0) { st.phase = "back"; st.reenterI = i; }
      else if (st.phase === "back" && pos === st.brokeDir) { st.phase = "out"; st.breakI = i; st.retested = false; }
      else if (st.phase === "back" && (st.brokeDir > 0 ? bar.c < st.cb : bar.c > st.cb)) st.retested = true;
    }
  }
}
/**
 * The space has to be untouched: how far back into it price traded between the move's end and the
 * break out of the box (the break itself, and the ride after it, is the trade and not a touch).
 */
function measureFill(st: Structure, bars: Bar[]): void {
  const impulse = st.impulse;
  if (!impulse) return;
  const space = impulse.dir < 0 ? impulse.from - st.top : st.floor - impulse.from;
  const until = st.phase === "out" && st.breakI >= 0 ? st.breakI : bars.length;
  let reach = 0;
  for (let i = impulse.toI + 1; i < until; i++) reach = Math.max(reach, impulse.dir < 0 ? bars[i]!.h - st.top : st.floor - bars[i]!.l);
  impulse.filled = space > 0 ? Math.min(1, reach / space) : 1;
}
/**
 * The consolidation price is working in now, read the way the user draws it (SPY 30m, Dec 21): a clear
 * one-way move leaves empty space, and every candle after it is the box. The wall facing the space sits
 * where the move was never traded back into (the outermost body of the first `minBoxBars` candles after
 * it; the part of the move those candles traded back over belongs to the box), and stays there: a close
 * out through it is the break. The far wall is the outermost body since. A smaller move inside a
 * consolidation whose space is still untouched is part of that consolidation, not a new box, so the
 * oldest such consolidation still holding wins over the newer ones nested in it. Null when no stretch
 * sits in front of a clear move with at least `minSpaceHeights` box heights of space behind it. Fewer
 * than `minContactsPerSide` turns at a wall make it a RANGE.
 */
export function latestConsolidation(bars: Bar[], cfg: PotterConfig = POTTER_CONFIG, tf?: Tf): Structure | null {
  const atr = atrSeries(bars, cfg.atrPeriod);
  const look = { ...cfg, impulseLookback: cfg.latestLookback, recentSpace: true };
  const last = bars.length - 1, hi = (i: number) => Math.max(bars[i]!.o, bars[i]!.c), lo = (i: number) => Math.min(bars[i]!.o, bars[i]!.c);
  const read = (found: Impulse, gap: boolean): Structure | null => {
    const dir = found.dir, formed = found.toI + cfg.minBoxBars;
    // Too few candles after the move: it is still running.
    if (formed > last) return null;
    // The body edge facing the space, as a height along the move (bigger = further from the space).
    const edge = (i: number) => dir * (dir > 0 ? lo(i) : hi(i));
    let reach = Infinity;
    for (let i = found.toI + 1; i <= formed; i++) reach = Math.min(reach, edge(i));
    // The move ends at its last candle those candles never traded back over; the rest of it is box.
    let k = found.toI;
    while (!gap && k > found.fromI && reach < dir * bars[k]!.c - cfg.breakAtr * atr[k]!) k--;
    const from = k + 1;
    for (let i = from; i <= found.toI; i++) reach = Math.min(reach, edge(i));
    const wall = dir * reach, buf = cfg.breakAtr * atr[formed]!;
    // The wall facing the space is fixed once the box has formed: the first close out through it ends the box.
    let end = last;
    for (let i = formed + 1; i <= last; i++) if (dir * (bars[i]!.c - wall) < -buf) { end = i - 1; break; }
    let far = -Infinity;
    for (let i = from; i <= end; i++) far = Math.max(far, dir * (dir > 0 ? hi(i) : lo(i)));
    const top = dir > 0 ? dir * far : wall, floor = dir > 0 ? wall : dir * far, height = top - floor;
    // The space starts where the move left the candles before it (the outermost body of that base): the
    // first small candles of the run that closed inside the base belong to it, and a gap off it is empty space too.
    let start = found.from;
    const f = found.fromI;
    if (!gap && f >= 1) {
      let base = -Infinity;
      for (let i = Math.max(0, f - cfg.minBoxBars); i < f; i++) base = Math.max(base, dir * (dir > 0 ? hi(i) : lo(i)));
      let leave = f;
      for (; leave < k && dir * bars[leave]!.c <= base; leave++) base = Math.max(base, dir * (dir > 0 ? hi(leave) : lo(leave)));
      // ...from that base's edge when the leaving candle gapped off it, else from that candle's open.
      start = dir * Math.min(dir * bars[leave]!.o, base);
    }
    const space = dir * (wall - start);
    if (!(height > 0) || space < cfg.minSpaceHeights * height) return null;
    const tol = Math.max(cfg.contactAtr * atr[end]!, cfg.contactHeightPct * height);
    const contacts: Structure["contacts"] = [];
    let lastH = -2, lastL = -2;
    for (let i = from; i <= end; i++) {
      const pH = i > from ? hi(i - 1) : -Infinity, nH = i < end ? hi(i + 1) : -Infinity;
      if (hi(i) >= top - tol && hi(i) >= pH && hi(i) >= nH) { if (i - lastH > 1) contacts.push({ i, kind: "H", price: hi(i) }); lastH = i; }
      const pL = i > from ? lo(i - 1) : Infinity, nL = i < end ? lo(i + 1) : Infinity;
      if (lo(i) <= floor + tol && lo(i) <= pL && lo(i) <= nL) { if (i - lastL > 1) contacts.push({ i, kind: "L", price: lo(i) }); lastL = i; }
    }
    const lastC = contacts[contacts.length - 1];
    if (!lastC) return null;
    const tops = contacts.filter((c) => c.kind === "H").length, floors = contacts.length - tops;
    const st: Structure = {
      kind: (tf != null && cfg.earlyBoxTfs.includes(tf)) || (tops >= cfg.minContactsPerSide && floors >= cfg.minContactsPerSide) ? "BOX" : "RANGE", top, floor, cb: (top + floor) / 2, height,
      topTouches: tops, floorTouches: floors, contacts, quality: "CLEAN",
      startI: from, lastContactI: end, lastContact: lastC.kind, atr: atr[end]!,
      phase: "in", brokeDir: 0, breakI: -1, reenterI: -1, isVoid: false, retested: false,
      extremeAfterBreak: NaN, endI: end, impulse: { ...found, from: start, toI: k, to: gap ? found.to : bars[k]!.c },
    };
    trackBreak(st, bars, cfg);
    measureFill(st, bars);
    return st;
  };
  let end = last, pick: Structure | null = null;
  const moves: { size: number; toI: number }[] = [];
  for (let tries = 0; tries < cfg.latestTries && end >= cfg.minBoxBars; tries++) {
    let impulse = findImpulse(bars, atr, end, look), gap = false;
    // A gap between two candles is empty space too: the newest of the two kinds of move is the one read.
    for (let g = end; g >= Math.max(2, end - cfg.latestLookback, (impulse?.fromI ?? 0) + 1); g--) {
      const jump = bars[g]!.o - bars[g - 1]!.c, base = atr[g - 1]!;
      if (base > 0 && Math.abs(jump) >= cfg.impulseAtr * base) { impulse = { fromI: g - 1, toI: g - 1, dir: jump > 0 ? 1 : -1, from: bars[g - 1]!.c, to: bars[g]!.o, atrs: Math.abs(jump) / base, filled: 0 }; gap = true; break; }
    }
    if (!impulse) break;
    const size = Math.abs(impulse.to - impulse.from);
    // The move is over at the first candle that closed about where it ended; the candles after it are the consolidation.
    if (!gap) {
      const { dir, to, fromI, toI } = impulse;
      for (let k = fromI; k < toI; k++) if (dir * (bars[k]!.c - to) >= -0.25 * atr[k]!) { impulse = { ...impulse, toI: k, to: bars[k]!.c }; break; }
    }
    const st = read(impulse, gap);
    // The newest consolidation is the read, unless an older one still holding contains it: the moves
    // since were small beside the empty space behind it (`subMovePct`), so they are part of its box.
    if (st) {
      const space = Math.abs((st.impulse!.dir > 0 ? st.floor : st.top) - st.impulse!.from);
      // Still holding, or broken toward its space after the newer one had formed inside it (that break is the trade).
      const holds = st.phase === "in" || (!st.isVoid && st.brokeDir === -st.impulse!.dir && pick != null && pick.startI + cfg.minBoxBars <= st.breakI);
      // The move that broke it is the break, not a move inside it.
      const inside = Math.max(0, ...moves.filter((m) => st.phase === "in" || m.toI < st.breakI).map((m) => m.size));
      if (!pick || (holds && inside < cfg.subMovePct * space)) pick = st;
    }
    moves.push({ size, toI: impulse.toI });
    end = impulse.fromI - 1;
  }
  return pick;
}

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

/** Finds consolidation structures from repeated contacts. `minContactsPerSide` bounces on BOTH sides = BOX; fewer = RANGE. */
export function findStructures(bars: Bar[], cfg: PotterConfig = POTTER_CONFIG): Structure[] {
  const out = structuresAt(bars, cfg);
  // Boxes come in more than one size: the same candles are read again with finer and coarser waves,
  // and a box is added unless it is another reading of one already found.
  const len = (o: Structure) => o.lastContactI - o.startI + 1;
  for (const swingAtr of cfg.swingScales) {
    if (swingAtr === cfg.swingAtr) continue;
    const boxes = out.filter((o) => o.kind === "BOX");
    for (const st of structuresAt(bars, { ...cfg, swingAtr })) {
      if (st.kind !== "BOX") continue;
      if (boxes.some((o) => Math.min(o.lastContactI, st.lastContactI) - Math.max(o.startI, st.startI) + 1 > 0.5 * Math.min(len(o), len(st)))) continue;
      boxes.push(st); out.push(st);
    }
  }
  return out.sort((x, y) => x.lastContactI - y.lastContactI || x.startI - y.startI);
}
function structuresAt(bars: Bar[], cfg: PotterConfig): Structure[] {
  const atr = atrSeries(bars, cfg.atrPeriod);
  const swings = findSwings(bars, atr, cfg);
  const out: Structure[] = [];
  type Touch = Swing & { /** The price where this bounce met the line. */ at: number };
  type Walk = { tops: Touch[]; floors: Touch[]; end: number; misses: number };
  // Walks the waves from `from` against two lines anchored on real bounce prices. A line only moves within
  // the bounces that reached it, so a wave that turns in mid-box never drags it into the candles.
  const walk = (from: number, topAt: Swing, floorAt: Swing): Walk | null => {
    if (!(topAt.body > floorAt.body)) return null;
    const tops: Touch[] = [], floors: Touch[] = [];
    let top = topAt.body, floor = floorAt.body, missRun = 0, misses = 0, missFrom = -1, b = from;
    for (; b < swings.length; b++) {
      const sw = swings[b]!, isTop = sw.kind === "H";
      const side = isTop ? tops : floors, line = isTop ? top : floor, out = isTop ? 1 : -1;
      const tol = Math.max(cfg.contactAtr * atr[sw.i]!, cfg.contactHeightPct * (top - floor));
      // How far the candle body closed out past the line (negative: it stopped short of it).
      const past = out * (sw.body - line), wickPast = out * (sw.wick - line);
      // A close out past the line is a break, not a bounce: the structure ends there (before the anchor it
      // means the line was drawn inside the candles, so this pair of lines is no box at all).
      if (past > (sw.live ? cfg.breakAtr * atr[sw.i]! : tol)) { if (!side.length) return null; break; }
      // Bodies first; a wick that reaches the same mark also counts (a wick through the line leaves it where it is).
      // A wave before the line's first bounce is the way into the structure, not a bounce off it.
      if (sw.i < (isTop ? topAt : floorAt).i) continue;
      const at = past >= -tol ? sw.body : cfg.wickContacts && wickPast >= -tol ? (wickPast <= tol ? sw.wick : line) : NaN;
      if (Number.isNaN(at)) {
        // A wave that turns in mid-box, short of the line, is sat through, not counted, once both lines
        // have a bounce (`missAfterContacts`) and price comes back to bounce again; otherwise the structure ends there.
        if (tops.length < cfg.missAfterContacts || floors.length < cfg.missAfterContacts || sw.live || missRun >= cfg.maxMisses || misses >= cfg.maxMissesPerBox) break;
        if (!missRun) missFrom = b;
        missRun++; misses++;
        continue;
      }
      missRun = 0;
      side.push({ ...sw, at });
      const m = mean(side.map((x) => x.at));
      if (isTop) top = m; else floor = m;
      if (!(top > floor)) return null;
    }
    // Misses with no bounce after them were the way out of the structure, not part of it.
    if (missRun) { b = missFrom; misses -= missRun; }
    return { tops, floors, end: b, misses };
  };
  // Reads the structure that starts at wave `a`: null when the waves there make neither a box nor a range.
  const make = (a: number): { st: Structure; isBox: boolean; b: number } | null => {
    // The lines start on one of the first bounces on each side; the pair with the most bounces on both wins.
    const firstOf = (kind: "H" | "L") => swings.slice(a, a + 2 * cfg.anchorSwings).filter((x) => x.kind === kind).slice(0, cfg.anchorSwings);
    let best: Walk | null = null;
    const rank = (w: Walk) => Math.min(w.tops.length, w.floors.length) * 1000 + (w.tops.length + w.floors.length) * 10 - w.misses;
    for (const t of firstOf("H")) for (const f of firstOf("L")) {
      const w = walk(a, t, f);
      if (w && w.tops.length && w.floors.length && (!best || rank(w) > rank(best))) best = w;
    }
    if (!best) return null;
    const { tops, floors, end: b } = best;
    const isBox = tops.length >= cfg.minContactsPerSide && floors.length >= cfg.minContactsPerSide;
    const isRange = !isBox && tops.length >= 1 && floors.length >= 1 && tops.length + floors.length >= 3;
    if (!isBox && !isRange) return null;
    // Bounces are counted against the middle of each zone; the line is drawn on its outer wall, the
    // furthest body or wick that bounced there, the way the box is drawn by hand.
    const top = Math.max(...tops.map((s) => s.at)), floor = Math.min(...floors.map((s) => s.at));
    if (!(top > floor)) return null;
    const contacts = [...tops, ...floors].sort((x, y) => x.i - y.i);
    const lastC = contacts[contacts.length - 1]!;
    const boxAtr = atr[lastC.i]!;
    const wickiness = mean(contacts.map((s) => Math.abs(s.wick - s.body))) / (boxAtr || 1);
    // A box is an impulse move, the empty space it left, then the bouncing consolidation. Bounces with
    // no impulse leading into them are only a range.
    const impulse = findImpulse(bars, atr, contacts[0]!.i, cfg, { top, floor });
    // ...and the consolidation has to last: a few wild candles are not a box.
    const lasted = lastC.i - contacts[0]!.i + 1 >= cfg.minBoxBars;
    const st: Structure = {
      kind: isBox && lasted && (impulse || !cfg.requireImpulse || cfg.impulseAtr <= 0) ? "BOX" : "RANGE", top, floor, cb: (top + floor) / 2, height: top - floor,
      topTouches: tops.length, floorTouches: floors.length,
      contacts: contacts.map((s) => ({ i: s.i, kind: s.kind, price: s.at })),
      quality: wickiness > cfg.cleanWickAtr ? "DIRTY" : "CLEAN",
      startI: contacts[0]!.i, lastContactI: lastC.i, lastContact: lastC.kind, atr: boxAtr,
      phase: "in", brokeDir: 0, breakI: -1, reenterI: -1, isVoid: false, retested: false,
      extremeAfterBreak: NaN, endI: lastC.i, impulse,
    };
    trackBreak(st, bars, cfg);
    // Counted from the impulse's end to the last candle inside the lines, a tight consolidation lasts as long as it looks.
    if (cfg.spanFromImpulse && st.kind === "RANGE" && isBox && impulse && st.endI - Math.min(impulse.toI, st.startI) + 1 >= cfg.minBoxBars) st.kind = "BOX";
    if (st.kind === "RANGE") st.rejected = !isBox ? "bounces" : !impulse ? "impulse" : "duration";
    measureFill(st, bars);
    return { st, isBox, b };
  };
  let a = 0;
  while (a < swings.length) {
    const r = make(a);
    if (!r) { a += 1; continue; }
    out.push(r.st);
    // A range hands its last wave to the next structure, so a box that starts there keeps that contact.
    a = Math.max(r.isBox ? r.b : r.b - 1, a + 1);
  }
  // The pass above reads the waves once, left to right, so a box that begins part-way through a looser
  // range was never tried. Every wave is tried as a start; a box is kept unless it is another reading
  // of one already found (they share most of their candles).
  if (cfg.everyStart) {
    const boxes = out.filter((o) => o.kind === "BOX");
    const len = (o: Structure) => o.lastContactI - o.startI + 1;
    for (let i = 0; i < swings.length; i++) {
      const st = make(i)?.st;
      if (!st || st.kind !== "BOX") continue;
      const dup = boxes.some((o) => Math.min(o.lastContactI, st.lastContactI) - Math.max(o.startI, st.startI) + 1 > 0.5 * Math.min(len(o), len(st)));
      if (!dup) { boxes.push(st); out.push(st); }
    }
    out.sort((x, y) => x.lastContactI - y.lastContactI || x.startI - y.startI);
  }
  return out;
}

export type Setup = "Cost Basis Break" | "Breakout" | "Breakdown" | "Punchback" | "Punchdown" | "Floor Reclaim" | "Top Rejection" | "Floor Punchback" | "Retest" | "EOD 24H" | "Cleaner Entry";
export type Status = "TRIGGERED" | "READY" | "WATCH";
export type Target = { price: number; label: string };
export type Signal = {
  ticker: string; tf: Tf; setup: Setup; status: Status; dir: "Long" | "Short";
  top: number; cb: number; floor: number; topTouches: number; floorTouches: number; quality: "CLEAN" | "DIRTY";
  trigger: number; triggerTf: Tf; stop: number; stopText: string;
  targets: Target[]; spaceAbove: string; spaceBelow: string; rr1: number | null; rr2: number | null;
  strike: string; expiry: string; hedge: string; flags: string[]; reason: string; sameBoxOn: Tf[];
  /** Newest price from the scan, not the last close of this (possibly monthly) candle. */
  live: number;
  /** The standing plan the other way: a 1H close through the opposite wall, half off at `t1`, the rest to `final`. */
  flip: { dir: "Long" | "Short"; trigger: number; t1: number | null; final: number | null };
  /** Which side of the box the empty space is on, and where it ends while it is still untouched. */
  spaceSide: "above" | "below" | null; spaceEnd: number | null;
  /** When the 1H candle that confirmed this entry closed (epoch seconds); null while nothing has fired. */
  firedAt: number | null;
  structuresInPath: number; bars: TfBar[]; box: Structure;
  /** The candle still open at the scan (display only: nothing is read from it). */
  forming?: TfBar;
  /** Set only on the end-of-day reads in `ScanResult.swing`: where the 24H candle stands against the wall. */
  swing?: SwingClose;
};
/**
 * HOLDING = today's 24H candle is outside the wall, before the end-of-day window; CLOSING = it is outside from 15:30 ET
 * (`eodStartMin`), the playbook's entry window; CLOSED = the newest finished 24H candle closed outside.
 */
export type SwingClose = { phase: "HOLDING" | "CLOSING" | "CLOSED"; /** When that 24H candle closes or closed (epoch seconds). */ closeAt: number };
export type TfState = "BOX" | "RANGE" | "VOID" | "UNBOXABLE";
export type TfAnalysis = { tf: Tf; state: TfState; box: Structure | null; structures: Structure[]; signal: Signal | null; bars: TfBar[]; live: number };

const fmt = (n: number) => (n >= 1000 ? n.toFixed(0) : n >= 100 ? n.toFixed(2) : n.toFixed(2));

function pathLevels(dir: 1 | -1, entry: number, box: Structure, all: Structure[], bars: Bar[], cfg: PotterConfig) {
  const edge = dir > 0 ? box.top : box.floor;
  const near = (o: Structure) => (dir > 0 ? o.floor : o.top);
  const far = (o: Structure) => (dir > 0 ? o.top : o.floor);
  const beyond = all
    .filter((o) => o !== box && o.kind === "BOX" && dir * (near(o) - edge) > 0)
    .sort((x, y) => dir * (near(x) - near(y)));
  const nb = beyond[0];
  const extreme = bars.reduce((m, b) => (dir > 0 ? Math.max(m, b.h) : Math.min(m, b.l)), dir > 0 ? -Infinity : Infinity);
  // The empty space this box sits in front of: the one-way move that led into it. A trade back through
  // it ("clear move down, take it up") ends where that move began, unless another box sits nearer.
  const origin = box.impulse && box.impulse.dir === -dir && box.impulse.filled <= cfg.spaceFilledPct && dir * (box.impulse.from - edge) > cfg.minRoomAtr * box.atr ? box.impulse.from : null;
  const spaceEnd = origin != null && (!nb || dir * (near(nb) - origin) >= 0) ? origin : null;
  const limit = spaceEnd ?? (nb ? near(nb) : dir * (extreme - edge) > cfg.minRoomAtr * box.atr ? extreme : null);
  const list: Target[] = [];
  const up = dir > 0, tol0 = 0.25 * box.atr;
  // The trade is box-to-box through empty space. The final target is where this move ends: the wall
  // ahead when the entry is inside the box, else the end of the empty space (the next box, or the
  // prior extreme). Target 1 is the "imbalance", the 50% mark from the entry to that final target.
  const inside = dir * (edge - entry) > tol0;
  const final: Target = inside ? { price: edge, label: up ? "Box top (sellers' wall)" : "Box floor (buyers' wall)" }
    : spaceEnd != null ? { price: spaceEnd, label: "End of the empty space: where the one-way move began" }
    : nb ? { price: near(nb), label: `End of the empty space: next box ${up ? "floor" : "top"}` }
    : limit != null ? { price: limit, label: `End of the empty space: prior ${up ? "high" : "low"}` }
    : { price: edge + dir * box.height, label: `One box height ${up ? "above" : "below"} (no structure in the way)` };
  if (inside && dir * (box.cb - entry) > tol0) list.push({ price: box.cb, label: "Cost basis: first target of the early entry" });
  else list.push({ price: (entry + final.price) / 2, label: `Imbalance, the 50% midpoint to the end of the space: trim ${cfg.trimPct}% (playbook range 50-70%), runners' stop to breakeven` });
  list.push(final);
  // Runners may be held for another leg.
  if (inside) list.push(limit != null ? { price: (edge + limit) / 2, label: `Runner: 50% of the empty space ${up ? "above" : "below"} the box` } : { price: edge + dir * box.height, label: "Runner: one box height past the wall" });
  else if (nb && spaceEnd == null) list.push({ price: nb.cb, label: "Runner: next box cost basis" });
  const tol = 0.25 * box.atr;
  const targets: Target[] = [];
  // A measured move on a tall, long-term box can point below zero; a price cannot go there.
  for (const t of list.filter((t) => t.price > 0 && dir * (t.price - entry) > tol).sort((x, y) => dir * (x.price - y.price))) {
    if (!targets.some((x) => Math.abs(x.price - t.price) < tol)) targets.push(t);
  }
  const space = limit == null ? "Open — no structure" : `${fmt(Math.min(edge, limit))}–${fmt(Math.max(edge, limit))} (50% at ${fmt((edge + limit) / 2)})`;
  const blocked = Boolean(nb) && Math.abs(near(nb!) - edge) < cfg.minRoomAtr * box.atr;
  const last = targets[Math.min(1, targets.length - 1)];
  const structuresInPath = 1 + (last ? beyond.filter((o) => dir * (last.price - near(o)) >= 0).length : 0);
  return { targets: targets.slice(0, 3), space, blocked, structuresInPath };
}

/** Only a proven whole box with qualifying untouched space supersedes nested boxes. A developing range is context, not a reason to discard a valid setup. */
export function canReplaceNested(box: Structure, cfg: PotterConfig = POTTER_CONFIG): boolean {
  return box.kind === "BOX" && !box.isVoid && (!cfg.requireUntouchedSpace || Boolean(box.impulse && box.impulse.filled <= cfg.spaceFilledPct))
    && (!cfg.wallEntriesOnly || (box.impulse?.atrs ?? 0) >= cfg.setupImpulseAtr);
}

/** Reads one timeframe: its active box and, if the rules allow, one signal. `bars` must be closed candles only. */
export function analyzeTf(ticker: string, tf: Tf, bars: TfBar[], live: number, cfg: PotterConfig = POTTER_CONFIG, pick?: { box: Structure; structures: Structure[] }): TfAnalysis {
  // The swing charts carry the playbook's own consolidation length.
  const ownBars = cfg.minBoxBarsByTf[tf];
  if (ownBars != null && ownBars !== cfg.minBoxBars) cfg = { ...cfg, minBoxBars: ownBars };
  const recent = bars.slice(-cfg.lookbackBars);
  const structures = pick?.structures ?? findStructures(recent, cfg);
  let box: Structure | null = pick?.box ?? null;
  const reach = (s: Structure) => live <= s.top + s.height && live >= s.floor - s.height;
  // The whole consolidation in front of the untouched empty space is the box; smaller boxes found inside it are part of it.
  if (!pick && cfg.wholeConsolidation) {
    const whole = latestConsolidation(recent, cfg, tf);
    if (whole && !whole.isVoid && reach(whole)) {
      // A developing range or already-filled space must not erase proven boxes inside it.
      // Keep the whole-consolidation drawing, but only a qualifying whole box can replace its nested candidates.
      if (canReplaceNested(whole, cfg)) {
        const eps = cfg.breakAtr * whole.atr;
        for (let i = structures.length - 1; i >= 0; i--) {
          const s = structures[i]!;
          if (s.startI >= whole.startI && s.top <= whole.top + eps && s.floor >= whole.floor - eps) structures.splice(i, 1);
        }
      }
      structures.push(whole);
      box = whole;
    }
  }
  for (let i = structures.length - 1; i >= 0 && !box; i--) {
    const s = structures[i]!;
    if (reach(s)) box = s;
  }
  // A real box that price is still at outranks a newer range or void drawn over the same prices.
  if (!pick && cfg.preferBox && box && (box.kind === "RANGE" || box.isVoid)) {
    for (let i = structures.length - 1; i >= 0; i--) {
      const s = structures[i]!;
      if (s.kind === "BOX" && !s.isVoid && reach(s) && (cfg.preferBox === "any" || (box.cb <= s.top && box.cb >= s.floor))) { box = s; break; }
    }
  }
  const base = { tf, structures, bars: recent, live };
  if (!box) return { ...base, state: "UNBOXABLE", box: null, signal: null };
  if (box.kind === "RANGE") return { ...base, state: "RANGE", box, signal: null };
  if (box.isVoid) return { ...base, state: "VOID", box, signal: null };

  const n = recent.length;
  const lastBar = recent[n - 1]!, prev = recent[n - 2] ?? lastBar;
  const { top, floor, cb, atr } = box;
  const buf = cfg.breakAtr * atr, ready = cfg.readyAtr * atr;
  const fresh = (i: number) => i >= n - cfg.freshBars;
  const tfName = TF_NAME[tf], closeName = cfg.hourlyConfirm ? "1H" : tfName;
  let d: Draft | null = null;
  const crossUp = prev.c <= cb && lastBar.c > cb, crossDown = prev.c >= cb && lastBar.c < cb;

  if (box.phase === "out") {
    // Full trigger: a candle CLOSE outside the box.
    if (fresh(box.breakI)) {
      d = box.brokeDir > 0
        ? { setup: "Breakout", status: "TRIGGERED", dir: 1, trigger: recent[box.breakI]!.c, stop: top, reason: `A ${tfName} candle closed above the box top at ${fmt(top)}.` }
        : { setup: "Breakdown", status: "TRIGGERED", dir: -1, trigger: recent[box.breakI]!.c, stop: floor, reason: `A ${tfName} candle closed below the box floor at ${fmt(floor)}.` };
    }
  } else if (box.phase === "back") {
    // Punchback: broke out up, came back in, retested inside, then closes back above cost basis (mirror: punchdown).
    const up = box.brokeDir > 0;
    const setup: Setup = up ? "Punchback" : "Punchdown";
    const word = up ? "above" : "below";
    if (box.retested && (up ? crossUp : crossDown)) {
      d = { setup, status: "TRIGGERED", dir: up ? 1 : -1, trigger: lastBar.c, stop: cb, reason: `Price broke ${up ? "out" : "down"}, came back into the box, retested, and a ${tfName} candle closed back ${word} cost basis at ${fmt(cb)}.` };
    } else if (box.retested && (up ? lastBar.c <= cb : lastBar.c >= cb) && Math.abs(live - cb) <= ready) {
      d = { setup, status: "READY", dir: up ? 1 : -1, trigger: cb, stop: cb, reason: `Back inside the box after a ${up ? "breakout" : "breakdown"} and sitting at cost basis ${fmt(cb)} — needs a ${closeName} close ${word} it.` };
    } else if (up ? lastBar.c <= cb || !box.retested : lastBar.c >= cb || !box.retested) {
      d = { setup, status: "WATCH", dir: up ? 1 : -1, trigger: cb, stop: cb, reason: `Price came back into the box after a ${up ? "breakout" : "breakdown"}; watching for a retest and a ${closeName} close ${word} cost basis ${fmt(cb)}.` };
    }
  } else {
    if (crossUp || crossDown) {
      // Core rule: a candle closes through cost basis. A short needs the close BELOW it first — never short into it.
      d = crossUp
        ? { setup: "Cost Basis Break", status: "TRIGGERED", dir: 1, trigger: lastBar.c, stop: cb, reason: `A ${tfName} candle closed up through cost basis at ${fmt(cb)}; next stop is the box top ${fmt(top)}.` }
        : { setup: "Cost Basis Break", status: "TRIGGERED", dir: -1, trigger: lastBar.c, stop: cb, reason: `A ${tfName} candle closed down through cost basis at ${fmt(cb)}; next stop is the box floor ${fmt(floor)}.` };
    } else d = insideDraft(box, lastBar, live, cfg, closeName);
  }
  const confirmTf = cfg.hourlyConfirm ? "1H" : tf;
  return { ...base, state: "BOX", box, signal: d ? draftSignal(ticker, tf, box, structures, recent, d, confirmTf, live, cfg) : null };
}

/** The live boxes price is within reach of on one timeframe, newest first: each can carry its own setup. */
export function liveBoxes(structures: Structure[], live: number): Structure[] {
  return structures.filter((s) => s.kind === "BOX" && !s.isVoid && live <= s.top + s.height && live >= s.floor - s.height).reverse();
}

/** State and untouched space lead; cleaner equal-state candidates win rather than search order. */
export function pickSetupAnalysis(first: TfAnalysis, others: TfAnalysis[], cfg: PotterConfig = POTTER_CONFIG): TfAnalysis {
  const worth = (an: TfAnalysis) => an.signal ? STATUS_RANK[an.signal.status] * 2 + (an.signal.flags.some((f) => f.startsWith("Empty space")) ? 0 : 1) : 9;
  return others.reduce((best, o) => worth(o) < worth(best) || (worth(o) === worth(best) && o.signal && best.signal && setupScore(o.signal, cfg) > setupScore(best.signal, cfg)) ? o : best, first);
}

type Draft = { setup: Setup; status: Status; dir: 1 | -1; trigger: number; stop: number; reason: string };
/**
 * The waiting read of a box price is still inside, never an entry itself. WATCH = price is at the top
 * or floor (arm it); READY = price is through that line in the still-open candle, or sitting at cost
 * basis, and only the `name` close is missing. Mid-box, away from every line, there is nothing to show.
 */
function insideDraft(box: Structure, lastBar: Bar, live: number, cfg: PotterConfig, name: string): Draft | null {
  const { top, floor, cb, atr } = box;
  const buf = cfg.breakAtr * atr, ready = cfg.readyAtr * atr;
  if (!cfg.wallEntriesOnly && lastBar.l < floor - buf && lastBar.c > floor) return { setup: "Floor Reclaim", status: "WATCH", dir: 1, trigger: cb, stop: floor, reason: `Price dipped under the floor ${fmt(floor)} and closed back above it; long only after a ${name} close above cost basis ${fmt(cb)}.` };
  if (!cfg.wallEntriesOnly && lastBar.h > top + buf && lastBar.c < top) return { setup: "Top Rejection", status: "WATCH", dir: -1, trigger: cb, stop: top, reason: `Price was rejected at the top ${fmt(top)} and closed back under it; short only after a ${name} close below cost basis ${fmt(cb)}.` };
  if (top - live <= ready && live > cb) return live > top + buf
    ? { setup: "Breakout", status: "READY", dir: 1, trigger: top, stop: top, reason: `Price is above the box top ${fmt(top)} right now; it fires if this ${name} candle closes above it.` }
    : { setup: "Breakout", status: "WATCH", dir: 1, trigger: top, stop: top, reason: `At the box top ${fmt(top)} (touch ${box.topTouches}) — arm it: the entry is a ${name} close above it.` };
  if (live - floor <= ready && live < cb) return live < floor - buf
    ? { setup: "Breakdown", status: "READY", dir: -1, trigger: floor, stop: floor, reason: `Price is below the box floor ${fmt(floor)} right now; it fires if this ${name} candle closes below it.` }
    : { setup: "Breakdown", status: "WATCH", dir: -1, trigger: floor, stop: floor, reason: `At the box floor ${fmt(floor)} (touch ${box.floorTouches}) — arm it: the entry is a ${name} close below it.` };
  if (!cfg.wallEntriesOnly && Math.abs(live - cb) <= ready) {
    const up = lastBar.c <= cb;
    return { setup: "Cost Basis Break", status: "READY", dir: up ? 1 : -1, trigger: cb, stop: cb, reason: `Sitting at cost basis ${fmt(cb)}; needs a ${name} close ${up ? "above" : "below"} it.` };
  }
  return null;
}
/** Turns a drafted setup on `box` into a full signal (targets, reward:risk, flags); null when it breaks straight into the next box. */
function draftSignal(ticker: string, tf: Tf, box: Structure, structures: Structure[], recent: TfBar[], d: Draft, triggerTf: Tf, live: number, cfg: PotterConfig): Signal | null {
  const { top, floor, cb, atr } = box;
  const path = pathLevels(d.dir, d.trigger, box, structures, recent, cfg);
  const other = pathLevels(d.dir > 0 ? -1 : 1, d.trigger, box, structures, recent, cfg);
  const breakSetup = d.setup === "Breakout" || d.setup === "Breakdown" || d.setup === "Retest";
  const stopLine = d.stop === top ? "box top" : d.stop === floor ? "box floor" : "cost basis";
  // Structure stop: a close back through the line (`stopRoomAtr` is 0: the playbook's stop is the wall itself).
  d = { ...d, stop: d.stop - d.dir * cfg.stopRoomAtr * atr };
  // A box qualifies only with untouched empty space beyond one of its walls.
  const untouched = Boolean(box.impulse && box.impulse.filled <= cfg.spaceFilledPct);
  if (cfg.requireUntouchedSpace && !untouched) return null;
  // The playbook's setup: a big move, the empty space it left still untouched, and a break of the wall that faces it.
  if (cfg.wallEntriesOnly && !breakSetup) return null;
  if (cfg.intoSpaceOnly && !(untouched && box.impulse!.dir === -d.dir)) return null;
  if (cfg.wallEntriesOnly && (box.impulse?.atrs ?? 0) < cfg.setupImpulseAtr) return null;
  // The standing plan the other way, from the opposite wall.
  const oppWall = d.dir > 0 ? floor : top;
  const back = pathLevels(d.dir > 0 ? -1 : 1, oppWall, box, structures, recent, cfg).targets;
  // The blender: a break straight into the next box has no room to travel, so it is not a setup.
  if (breakSetup && path.blocked) return null;
  if (breakSetup && !path.targets.length) return null;
  const risk = Math.max(Math.abs(d.trigger - d.stop), cfg.minRiskAtr * atr);
  const rr = (t?: Target) => (t ? Math.round((Math.abs(t.price - d.trigger) / risk) * 10) / 10 : null);
  const flags: string[] = [];
  if (Math.max(box.topTouches, box.floorTouches) >= cfg.exhaustedContacts) flags.push(`${box.topTouches >= cfg.exhaustedContacts ? "Top" : "Floor"} touched ${Math.max(box.topTouches, box.floorTouches)}x — exhausted`);
  else if ((d.dir > 0 ? box.topTouches : box.floorTouches) >= cfg.standardContacts) flags.push("3rd touch — break zone");
  if (d.setup === "Floor Punchback" || d.setup === "Top Rejection") flags.push("Early entry");
  // "Clear move down, take it up; clear move up, take it down": the side the empty space is on.
  if (box.impulse && box.impulse.dir === -d.dir && box.impulse.filled <= cfg.spaceFilledPct) flags.push(`Empty space ${d.dir > 0 ? "above" : "below"} to fill`);
  else if (box.impulse && box.impulse.dir === -d.dir) flags.push(`Space ${d.dir > 0 ? "above" : "below"} already traded into`);
  else if (box.impulse) flags.push("Away from the empty space");
  if (Math.min(box.topTouches, box.floorTouches) < cfg.minContactsPerSide) flags.push(`Early box — unproven walls (${box.topTouches} top / ${box.floorTouches} floor bounces)`);
  else if (Math.min(box.topTouches, box.floorTouches) < cfg.standardContacts) flags.push(`Early box — ${box.topTouches} top / ${box.floorTouches} floor bounces`);
  return {
    ticker, tf, setup: d.setup, status: d.status, dir: d.dir > 0 ? "Long" : "Short",
    top, cb, floor, topTouches: box.topTouches, floorTouches: box.floorTouches, quality: box.quality,
    trigger: d.trigger, triggerTf, stop: d.stop,
    stopText: `Out if a ${TF_NAME[triggerTf]} candle closes ${d.dir > 0 ? "below" : "above"} ${fmt(d.stop)}: back ${stopLine === "cost basis" ? "through cost basis" : `inside the box at the ${stopLine}`}. A structure stop, never a percentage. After Target 1 the runners' stop is breakeven (the entry).`,
    flip: { dir: d.dir > 0 ? "Short" : "Long", trigger: oppWall, t1: back[0]?.price ?? null, final: back[1]?.price ?? back[0]?.price ?? null },
    spaceSide: box.impulse ? (box.impulse.dir < 0 ? "above" : "below") : null, spaceEnd: untouched ? box.impulse!.from : null,
    targets: path.targets, spaceAbove: (d.dir > 0 ? path : other).space, spaceBelow: (d.dir > 0 ? other : path).space,
    rr1: rr(path.targets[0]), rr2: rr(path.targets[1]),
    strike: "", expiry: "", hedge: "", flags, reason: d.reason, sameBoxOn: [], live, firedAt: null, structuresInPath: path.structuresInPath, bars: recent, box,
  };
}

/** The candle whose close confirms an entry on a box of this timeframe: `fineConfirmTf` on the short boxes, 1H on the rest. */
export const confirmTfOf = (tf: Tf, cfg: PotterConfig = POTTER_CONFIG): Tf => (cfg.fineConfirmTfs.includes(tf) ? cfg.fineConfirmTf : "1H");
/** That rule in words, for the page (never a second copy of the numbers). */
export function confirmRuleText(cfg: PotterConfig = POTTER_CONFIG): string {
  const short = TFS.filter((t) => cfg.fineConfirmTfs.includes(t)), long = TFS.filter((t) => !cfg.fineConfirmTfs.includes(t) && HOURLY_TFS.includes(t));
  return `${TF_NAME[cfg.fineConfirmTf]} on boxes up to ${TF_NAME[short[0] ?? cfg.fineConfirmTf]}, 1H on ${TF_NAME[long.at(-1) ?? "2H"]} and longer`;
}

const ET_CLOSE = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" });
/**
 * A CLOSED configured confirming candle crosses out through a wall (or legacy cost basis), within
 * the `hourlyFreshBars`-hour freshness window, with the newest confirming close still on that side.
 * Short boxes require real 15m candles; 2H and up use 1H. A native close never fires on its own; once the window has
 * passed the setup is no longer Fired, and a box price already closed out of has no entry left.
 */
export function applyHourlyEntries(ticker: string, byTf: TfAnalysis[], hourly: TfBar[], live: number, cfg: PotterConfig = POTTER_CONFIG, fine?: { tf: Tf; bars: TfBar[] }): void {
  if (!cfg.hourlyConfirm) return;
  for (const an of byTf) {
    // A short box needs the specified real confirming candles, never a 30-minute or hourly substitute.
    const short = cfg.fineConfirmTfs.includes(an.tf);
    const useFine = short && fine?.tf === cfg.fineConfirmTf && fine.bars.length > 0;
    if (short && !useFine) { an.signal = null; continue; }
    const h1 = useFine ? fine.bars : hourly, ctf: Tf = useFine ? fine.tf : "1H", cn = TF_NAME[ctf];
    // A fired entry stays listed for the same stretch of time whichever candle confirmed it.
    const freshBars = Math.max(1, Math.round((cfg.hourlyFreshBars * 3600) / TF_SEC[ctf]));
    const n = h1.length, lc = h1[n - 1];
    if (!lc) continue;
    const box = an.box;
    if (!box || box.kind !== "BOX" || box.isVoid) continue;
    const nativeFired = an.signal?.status === "TRIGGERED";
    // Eligibility belongs to the structure, not a provisional plan at the native close price.
    // That price can already be beyond the target while the earlier confirming entry is still valid.
    const nativeBreakEligible = box.phase === "out" && box.breakI >= Math.max(0, an.bars.length - cfg.freshBars);
    // A break this timeframe's own candles saw too long ago has no entry left to confirm.
    const { top, floor, cb } = box, name = TF_NAME[an.tf];
    const buf = cfg.breakAtr * box.atr, side = (b: Bar) => (b.c > top + buf ? 1 : b.c < floor - buf ? -1 : 0);
    const whenLc = ET_CLOSE.format(new Date(lc.end * 1000));
    if (box.phase === "out" && !nativeBreakEligible) {
      // The break itself has passed. What is left is the retest of the wall, or the flip when price closes back inside.
      const bd = box.brokeDir as 1 | -1, up = bd > 0, wall = up ? top : floor, near = cfg.readyAtr * box.atr, pv = h1[n - 2];
      const past = bd * (live - wall);
      // "Tagged the wall" is measured on the confirming candles' own scale: a Weekly box's ATR is many 1H candles wide,
      // and with it a 1H candle 14% under the wall (MRVL Weekly, Dec 29) counted as a retest of it.
      const tag = retestReach(box.atr, h1, cfg);
      let r: Draft | null = null, fired = false;
      if (cfg.earlyEntries && pv && side(pv) === bd && side(lc) === 0 && bd * (lc.c - cb) > 0) {
        fired = true;
        r = { setup: up ? "Top Rejection" : "Floor Punchback", status: "TRIGGERED", dir: up ? -1 : 1, trigger: lc.c, stop: wall,
          reason: `After the ${up ? "breakout" : "breakdown"}, the ${cn} candle that closed ${whenLc} ET closed back inside the ${name} box ${up ? "top" : "floor"} at ${fmt(wall)}: the ${up ? "call" : "put"} idea is dead, bias flips ${up ? "short" : "long"}. First target is cost basis ${fmt(cb)}.` };
      } else if (cfg.retestEntries && pv && side(pv) === bd && side(lc) === bd && (up ? lc.l <= top + tag : lc.h >= floor - tag)) {
        fired = true;
        r = { setup: "Retest", status: "TRIGGERED", dir: bd, trigger: lc.c, stop: wall,
          reason: `Price broke ${up ? "above" : "below"} the ${name} box, came back to the ${up ? "top" : "floor"} at ${fmt(wall)}, and the ${cn} candle that closed ${whenLc} ET tagged it and closed back ${up ? "above" : "below"}: the retest entry.` };
      } else if (cfg.retestEntries && side(lc) === bd && past <= near && past >= -buf) {
        r = { setup: "Retest", status: "WATCH", dir: bd, trigger: wall, stop: wall,
          reason: `Price broke ${up ? "above" : "below"} the ${name} box and is back at the ${up ? "top" : "floor"} ${fmt(wall)}. Arm it: the retest entry is a ${cn} candle that tags the wall and closes back ${up ? "above" : "below"} it.` };
      }
      an.signal = r ? draftSignal(ticker, an.tf, box, an.structures, an.bars, r, ctf, live, cfg) : null;
      if (an.signal && fired) an.signal.firedAt = lc.end;
      continue;
    }
    let d: Draft | null = null, firedAt = 0;
    for (let i = n - 1; i >= Math.max(0, n - freshBars) && !d; i--) {
      const b = h1[i]!, p = h1[i - 1], s = side(b), when = ET_CLOSE.format(new Date(b.end * 1000));
      if (s !== 0) {
        // Crossed out on this candle (the one before was not already out there) and still holding.
        // With wall entries only, a box price came back into can break its walls again.
        if ((box.phase === "back" && !cfg.wallEntriesOnly) || (p && side(p) === s) || side(lc) !== s) continue;
        const up = s > 0, line = up ? top : floor;
        d = { setup: up ? "Breakout" : "Breakdown", status: "TRIGGERED", dir: s, trigger: b.c, stop: line,
          reason: `The ${cn} candle that closed ${when} ET closed ${up ? "above" : "below"} the ${name} box ${up ? "top" : "floor"} at ${fmt(line)}, and the latest ${cn} close is still ${up ? "above" : "below"} it — the entry confirmation.` };
      } else if (cfg.earlyEntries && p && box.phase !== "out" && (b.l < floor - buf || side(p) === -1) && b.c > floor && b.c < cb && lc.c > floor && lc.c < cb) {
        // Early floor entry: wicked (or closed) under the floor, body closed back inside. Buyers hold the wall.
        d = { setup: "Floor Punchback", status: "TRIGGERED", dir: 1, trigger: b.c, stop: floor,
          reason: `The ${cn} candle that closed ${when} ET went under the ${name} box floor at ${fmt(floor)} and its body closed back inside: the early floor entry. First target is cost basis ${fmt(cb)}, then the top ${fmt(top)}.` };
      } else if (cfg.earlyEntries && p && box.phase !== "out" && (b.h > top + buf || side(p) === 1) && b.c < top && b.c > cb && lc.c < top && lc.c > cb) {
        d = { setup: "Top Rejection", status: "TRIGGERED", dir: -1, trigger: b.c, stop: top,
          reason: `The ${cn} candle that closed ${when} ET went over the ${name} box top at ${fmt(top)} and its body closed back inside: sellers hold the wall. First target is cost basis ${fmt(cb)}, then the floor ${fmt(floor)}.` };
      } else if (!cfg.wallEntriesOnly && p && box.phase !== "out") {
        const dir = p.c <= cb && b.c > cb ? 1 : p.c >= cb && b.c < cb ? -1 : 0;
        if (!dir || dir * (lc.c - cb) <= 0) continue;
        const up = dir > 0, word = up ? "above" : "below";
        if (box.phase === "back") {
          // Punchback: only back through cost basis the way it first broke, after a retest.
          if (!box.retested || dir !== box.brokeDir) continue;
          d = { setup: up ? "Punchback" : "Punchdown", status: "TRIGGERED", dir, trigger: b.c, stop: cb,
            reason: `Price broke ${up ? "out" : "down"}, came back into the ${name} box, retested, and the ${cn} candle that closed ${when} ET closed back ${word} cost basis at ${fmt(cb)}.` };
        } else {
          d = { setup: "Cost Basis Break", status: "TRIGGERED", dir, trigger: b.c, stop: cb,
            reason: `The ${cn} candle that closed ${when} ET closed ${up ? "up" : "down"} through the ${name} box's cost basis at ${fmt(cb)}; next stop is the box ${up ? `top ${fmt(top)}` : `floor ${fmt(floor)}`}.` };
        }
      }
      if (d) firedAt = b.end;
    }
    if (d) {
      an.signal = draftSignal(ticker, an.tf, box, an.structures, an.bars, d, ctf, live, cfg);
      if (an.signal) an.signal.firedAt = firedAt;
    } else if (box.phase === "out" || (box.phase === "in" && side(lc) !== 0)) {
      // Closed out of the box earlier, or closed out and came back: the entry has passed.
      an.signal = null;
    } else if (box.phase === "in" || nativeFired) {
      // Still inside with no fresh hourly cross: only the waiting read, never Fired.
      const w = insideDraft(box, lc, live, cfg, cn);
      an.signal = w ? draftSignal(ticker, an.tf, box, an.structures, an.bars, w, ctf, live, cfg) : null;
    } else {
      // Back inside after a break: it is a box again, so the walls can be armed like any other
      // (the count does not restart). Away from every line there is nothing to arm.
      const w = side(lc) === 0 ? insideDraft(box, lc, live, cfg, cn) : null;
      if (w && w.setup !== "Cost Basis Break") an.signal = draftSignal(ticker, an.tf, box, an.structures, an.bars, w, ctf, live, cfg);
      else if (an.signal?.status === "WATCH") an.signal = null;
    }
  }
}

export type Regime = "Uptrend" | "Downtrend" | "Range";
/** Index context on the 24H: higher highs and higher lows = uptrend; lower and lower = downtrend. */
export function regimeOf(daily: Bar[], cfg: PotterConfig = POTTER_CONFIG): Regime {
  const sw = findSwings(daily, atrSeries(daily, cfg.atrPeriod), { ...cfg, swingAtr: cfg.regimeSwingAtr });
  const hs = sw.filter((s) => s.kind === "H").slice(-2), ls = sw.filter((s) => s.kind === "L").slice(-2);
  if (hs.length < 2 || ls.length < 2) return "Range";
  const hh = hs[1]!.body > hs[0]!.body, hl = ls[1]!.body > ls[0]!.body;
  return hh && hl ? "Uptrend" : !hh && !hl ? "Downtrend" : "Range";
}

export function strikeNear(price: number): number {
  const step = price < 25 ? 0.5 : price < 250 ? 1 : 5;
  return Math.round(price / step) * step;
}

/** Strike at the target, expiry of one week per structure in the path plus a buffer week. */
export function optionsPlan(s: Signal, regime: Regime, nowSec: number, cfg: PotterConfig = POTTER_CONFIG) {
  const speculative = TFS.indexOf(s.tf) >= TFS.indexOf("30m");
  const t1 = s.targets[0], t2 = s.targets[1];
  const strike = t1 ? `${fmt(strikeNear(t1.price))} ${s.dir === "Long" ? "call" : "put"} (at Target 1)${t2 ? ` or ${fmt(strikeNear(t2.price))} (at Target 2)` : ""}` : "";
  const bear = regime === "Downtrend";
  let weeks = s.structuresInPath + cfg.expiryBufferWeeks + (bear ? cfg.bearExtraWeeks : 0);
  let math = `${s.structuresInPath} structure${s.structuresInPath === 1 ? "" : "s"} + ${cfg.expiryBufferWeeks} buffer${bear ? ` + ${cfg.bearExtraWeeks} for the downtrend` : ""} = ${weeks} week${weeks === 1 ? "" : "s"}`;
  if (!speculative && weeks * 7 < cfg.minSwingDays) { weeks = Math.ceil(cfg.minSwingDays / 7); math += `, raised to ${weeks} weeks (never inside ~${cfg.minSwingDays} days on a swing)`; }
  const d = new Date((nowSec + weeks * 7 * 86400) * 1000);
  d.setUTCDate(d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7)); // the Friday on or after
  const expiry = `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} — ${math}`;
  const hedge = speculative
    ? "SPECULATIVE lower-timeframe setup: take it unhedged or not at all. 0DTE only as a speculative choice."
    : s.dir === "Long"
      ? `Optional hedge: a cheap far out-of-the-money put near ${fmt(strikeNear(s.floor - (s.stop <= s.floor ? s.top - s.floor : 0) * 0.5))}, about 1/4 the size of the long. When hedged, the hedge is the stop.`
      : "";
  return { strike, expiry, hedge, speculative };
}

export type Summary = { ticker: string; state: string; position: string; nearest: string; price: number; top: number | null; cb: number | null; floor: number | null };
export type ScanResult = { signals: Signal[]; summary: Summary; byTf: TfAnalysis[];
  /** End-of-day reads on the swing boxes (`dailyCloseEntries`): never part of `signals`, so Fired / Ready / Watch, the session log and the box map do not count them. */
  swing?: Signal[] };

const sameBox = (a: Structure, b: Structure, cfg: PotterConfig) => {
  const tol = cfg.sameBoxPct * Math.max(a.height, b.height);
  return Math.abs(a.top - b.top) <= tol && Math.abs(a.floor - b.floor) <= tol;
};

/** Where one ticker sits on one timeframe: its structure, the live price against it and the nearest line. */
export function summarize(ticker: string, d: TfAnalysis | undefined, live: number): Summary {
  const b = d?.box ?? null;
  let position = "—", nearest = "—";
  if (b && Number.isFinite(live)) {
    const near = 0.35 * b.atr;
    position = live > b.top + near ? "Above the box" : live < b.floor - near ? "Below the box" : Math.abs(live - b.top) <= near ? "At the top" : Math.abs(live - b.floor) <= near ? "At the floor" : live >= b.cb ? "Above cost basis" : "Below cost basis";
    const lines = [{ n: "top", p: b.top }, { n: "cost basis", p: b.cb }, { n: "floor", p: b.floor }].sort((x, y) => Math.abs(x.p - live) - Math.abs(y.p - live));
    const l = lines[0]!;
    nearest = `${(Math.abs(l.p - live) / live * 100).toFixed(1)}% from the ${l.n} (${fmt(l.p)})`;
  }
  const state = !d || d.state === "UNBOXABLE" ? "No structure" : d.state === "RANGE" ? "Range (no entries)" : d.state === "VOID" ? "Void box (levels only)" : `${b!.quality === "CLEAN" ? "Clean" : "Dirty"} box`;
  return { ticker, state, position, nearest, price: live, top: b?.top ?? null, cb: b?.cb ?? null, floor: b?.floor ?? null };
}

/**
 * Scans one ticker top-down across `tfs` (every timeframe by default). `hourly` and `m5` must include
 * extended hours; `m5` may be empty when no timeframe under 1H is scanned. Monthly candles come from
 * the exchange's own monthly bars (`monthly`), since the hourly feed only reaches back a year.
 */
/** How close to a broken wall the confirming candle must come to count as its retest: `readyAtr` of that candle
 *  size's own ATR, never more than the box's. */
export function retestReach(boxAtr: number, confirm: readonly Bar[], cfg: PotterConfig = POTTER_CONFIG): number {
  const own = atrSeries(confirm.slice(-(cfg.atrPeriod * 3)), cfg.atrPeriod).at(-1);
  return cfg.readyAtr * Math.min(boxAtr, own != null && own > 0 ? own : boxAtr);
}
/**
 * The playbook's swing entry: the 24H candle's body closing outside the box, decided at the end of the day ("no body
 * close, no trade"; a wick through the wall that closes back inside is nothing). For each swing-timeframe box (`swingTfs`)
 * still standing, the newest 24H candle is read against the wall that faces the untouched empty space: outside it today
 * (HOLDING), outside it in the end-of-day window from `eodStartMin` (CLOSING), or closed outside it (CLOSED, kept
 * until the next regular session opens). It must be that candle's own break (the day before closed inside), price must
 * still be outside, and every gate of a wall break applies (`draftSignal`). `days` are all 24H candles, the open one
 * included; `cands` each timeframe's boxes, the shown one first.
 */
export function dailyCloseEntries(ticker: string, cands: { tf: Tf; list: TfAnalysis[] }[], days: TfBar[], nowSec: number, live: number, cfg: PotterConfig = POTTER_CONFIG): Signal[] {
  const out: Signal[] = [];
  if (!cfg.dailyCloseEntries || days.length < 3 || !Number.isFinite(live)) return out;
  const n = days.length, nowMin = etMinuteOfDay(nowSec);
  // Before the regular session opens, the newest finished day is still the one to read.
  const k = days[n - 1]!.end > nowSec && nowMin < 570 ? n - 2 : n - 1;
  const day = days[k]!, prev = days[k - 1];
  if (!prev) return out;
  const phase: SwingClose["phase"] = day.end <= nowSec ? "CLOSED" : nowMin >= cfg.eodStartMin ? "CLOSING" : "HOLDING";
  const when = ET_CLOSE.format(new Date(day.end * 1000)).split(/[ ,]/)[0];
  for (const { tf, list } of cands) {
    if (!cfg.swingTfs.includes(tf)) continue;
    const seen = new Set<Structure>();
    for (const an of list) {
      const box = an.box;
      if (!box || seen.has(box) || box.kind !== "BOX" || box.isVoid) continue;
      seen.add(box);
      const buf = cfg.breakAtr * box.atr, side = (c: number) => (c > box.top + buf ? 1 : c < box.floor - buf ? -1 : 0);
      const dir = side(day.c);
      // This candle's own break, with price still out there: a day that was already outside is a past entry.
      if (!dir || side(prev.c) === dir || side(live) !== dir) continue;
      // The box's own candles may have closed out only on their newest candle (the 24H candle read near the close); an older break has passed.
      if (box.phase === "out" && (box.brokeDir !== dir || box.breakI < an.bars.length - 1)) continue;
      const up = dir > 0, wall = up ? box.top : box.floor, name = TF_NAME[tf], word = up ? "above" : "below";
      const d: Draft = phase === "CLOSED"
        ? { setup: up ? "Breakout" : "Breakdown", status: "TRIGGERED", dir, trigger: day.c, stop: wall, reason: `The 24H candle closed ${word} the ${name} box ${up ? "top" : "floor"} at ${fmt(wall)} on ${when}: the playbook's end-of-day swing entry.` }
        : { setup: up ? "Breakout" : "Breakdown", status: "READY", dir, trigger: wall, stop: wall, reason: phase === "CLOSING"
          ? `Today's 24H candle is ${word} the ${name} box ${up ? "top" : "floor"} at ${fmt(wall)} into the close: the end-of-day swing entry if it closes there.`
          : `Today's 24H candle is ${word} the ${name} box ${up ? "top" : "floor"} at ${fmt(wall)}; the swing entry is decided at the close (from 15:30 ET).` };
      const s = draftSignal(ticker, tf, box, an.structures, an.bars, d, "24H", live, cfg);
      if (!s) continue;
      s.swing = { phase, closeAt: day.end };
      if (phase === "CLOSED") s.firedAt = day.end;
      out.push(s);
      break;
    }
  }
  return out;
}
export function scanTicker(ticker: string, hourly: Bar[], m5: Bar[], nowSec: number, regime: Regime, cfg: PotterConfig = POTTER_CONFIG, tfs: readonly Tf[] = TFS, monthly: Bar[] = []): ScanResult {
  const live = (m5[m5.length - 1] ?? hourly[hourly.length - 1])?.c ?? NaN;
  const nowMin = etMinuteOfDay(nowSec);
  const byTf: TfAnalysis[] = [];
  const alts = new Map<Tf, TfAnalysis[]>();
  const closedOf: Partial<Record<Tf, TfBar[]>> = {}, formingOf: Partial<Record<Tf, TfBar>> = {};
  for (const tf of tfs) {
    const all = aggregate(tf === "M" ? monthly : HOURLY_TFS.includes(tf) ? hourly : m5, tf);
    // No lookahead: only candles that have fully closed. The one exception the strategy names is the
    // 24H candle read near the close (15:30 ET onwards), its default end-of-day entry.
    const closed = all.filter((b) => b.end <= nowSec || (tf === "24H" && b === all[all.length - 1] && nowMin >= cfg.eodStartMin && b.end > nowSec && b.end - nowSec < 5 * 3600));
    closedOf[tf] = closed;
    const open = all.find((b) => b.end > nowSec && !closed.includes(b));
    if (open) formingOf[tf] = open;
    if (closed.length < 20) { byTf.push({ tf, state: "UNBOXABLE", box: null, structures: [], signal: null, bars: closed, live }); continue; }
    const first = analyzeTf(ticker, tf, closed, live, cfg);
    byTf.push(first);
    // Every live box near price is read, not only the newest: the one with a setup is the one to show.
    if (cfg.boxCandidates > 1) alts.set(tf, liveBoxes(first.structures, live).filter((b) => b !== first.box).slice(0, cfg.boxCandidates - 1).map((box) => analyzeTf(ticker, tf, closed, live, cfg, { box, structures: first.structures })));
  }
  const durations = (byTf.find((x) => x.tf === "24H")?.structures ?? []).filter((s) => s.kind === "BOX" && s.phase !== "in").map((s) => s.endI - s.startI + 1);
  const avgDays = durations.length >= 2 ? mean(durations) : null;
  const signals: Signal[] = [];
  // Higher boxes confirm on 1H; short boxes use the real fine feed below.
  const h1 = closedOf["1H"] ?? aggregate(hourly, "1H").filter((b) => b.end <= nowSec);
  // Short boxes require real 15-minute-or-smaller input. Missing fine data never substitutes a slower close.
  const gaps = m5.slice(-6).map((b, i, a) => (i ? b.t - a[i - 1]!.t : Infinity)), step = Math.min(...gaps, Infinity);
  const fineTf: Tf | null = step <= 900 ? cfg.fineConfirmTf : null;
  const fine = fineTf ? { tf: fineTf, bars: closedOf[fineTf] ?? aggregate(m5, fineTf).filter((b) => b.end <= nowSec) } : undefined;
  applyHourlyEntries(ticker, byTf, h1, live, cfg, fine);
  // Fired first, then Ready, then Watch; among equals a setup into untouched empty space, then the newest box.
  byTf.forEach((an, i) => {
    const others = alts.get(an.tf);
    if (!others?.length) return;
    applyHourlyEntries(ticker, others, h1, live, cfg, fine);
    byTf[i] = pickSetupAnalysis(an, others, cfg);
  });
  byTf.forEach((an, idx) => {
    const s = an.signal;
    if (!s || !an.box) return;
    s.sameBoxOn = byTf.filter((o) => o !== an && o.box && o.box.kind === "BOX" && sameBox(o.box, an.box!, cfg)).map((o) => o.tf);
    if (s.sameBoxOn.length) s.flags.push(`Same box on ${s.sameBoxOn.map((t) => TF_NAME[t]).join(", ")}`);
    if (s.tf === "24H" && s.triggerTf === "24H" && s.status === "TRIGGERED" && (s.setup === "Cost Basis Break" || s.setup === "Breakout" || s.setup === "Breakdown")) {
      s.reason = `End-of-day 24H entry (${s.setup.toLowerCase()}): ${s.reason}`;
      s.setup = "EOD 24H";
    }
    // Cleaner entry: price is already through the line but the higher candle has not closed. Step down
    // and take the lower close as the trigger, only while it is the same box at every step.
    if (!cfg.hourlyConfirm && s.status === "READY" && HOURLY_TFS.includes(s.tf) && (s.dir === "Long" ? live > s.trigger : live < s.trigger)) {
      for (let j = idx + 1; j < byTf.length; j++) {
        const low = byTf[j]!;
        // The 3 Day candle is not a step on the Weekly's way down: Weekly still reads the 24H first.
        if (low.tf === "3D") continue;
        if (!low.box || low.box.kind !== "BOX" || !sameBox(low.box, an.box, cfg)) break;
        const lc = (closedOf[low.tf] ?? [])[(closedOf[low.tf] ?? []).length - 1];
        if (lc && (s.dir === "Long" ? lc.c > s.trigger : lc.c < s.trigger)) {
          // The entry moves to the lower close, so the plan is re-read from there: targets already behind
          // it drop out, and with none left ahead there is nothing to enter for.
          const sign = s.dir === "Long" ? 1 : -1, ahead = s.targets.filter((t) => sign * (t.price - lc.c) > 0.25 * an.box!.atr);
          if (!ahead.length) break;
          const risk = Math.max(Math.abs(lc.c - s.stop), cfg.minRiskAtr * an.box.atr);
          const rr = (t?: Target) => (t ? Math.round((Math.abs(t.price - lc.c) / risk) * 10) / 10 : null);
          s.targets = ahead; s.rr1 = rr(ahead[0]); s.rr2 = rr(ahead[1]);
          s.reason = `Cleaner entry: the ${TF_NAME[low.tf]} candle closed ${s.dir === "Long" ? "above" : "below"} ${fmt(s.trigger)} on the same box as the ${TF_NAME[s.tf]}. ${s.reason}`;
          s.setup = "Cleaner Entry"; s.status = "TRIGGERED"; s.triggerTf = low.tf; s.trigger = lc.c;
          break;
        }
      }
    }
    if (s.tf === "24H" && avgDays != null && an.box.phase === "in" && an.box.endI - an.box.startI + 1 > avgDays) s.flags.push(`Over-aged box (${an.box.endI - an.box.startI + 1} days vs ${Math.round(avgDays)} usual) — coiled`);
    if (regime === "Downtrend") s.flags.push(s.dir === "Long" ? "Bear regime — caution on longs" : "Bear regime — shorts favoured");
    if (s.rr1 != null && s.rr1 >= cfg.minRewardRisk) s.flags.push(`R/R ${s.rr1} to Target 1`);
    if (s.status === "TRIGGERED") {
      const plan = optionsPlan(s, regime, nowSec, cfg);
      s.strike = plan.strike; s.expiry = plan.expiry; s.hedge = plan.hedge;
      if (plan.speculative) s.flags.push("SPECULATIVE");
    }
    const open = formingOf[s.tf];
    if (open) s.forming = open;
    signals.push(s);
  });
  const swing = dailyCloseEntries(ticker, byTf.map((an) => ({ tf: an.tf, list: [an, ...(alts.get(an.tf) ?? [])] })), aggregate(hourly, "24H"), nowSec, live, cfg);
  for (const s of swing) { const open = formingOf[s.tf]; if (open) s.forming = open; }
  // Higher-timeframe boxes govern and lower timeframes only refine: a setup under the 24H is read against the swing setups.
  const lead = [...signals, ...swing].filter((x) => cfg.swingTfs.includes(x.tf));
  for (const s of signals) {
    if (TFS.indexOf(s.tf) <= TFS.indexOf("24H")) continue;
    const same = lead.find((x) => x.dir === s.dir), other = lead.find((x) => x.dir !== s.dir);
    if (same) s.flags.push(`With the ${TF_NAME[same.tf]} setup`);
    else if (other) s.flags.push(`Against the ${TF_NAME[other.tf]} setup`);
  }
  return { signals, byTf, swing, summary: summarize(ticker, byTf.find((x) => x.tf === "24H"), live) };
}

const STATUS_RANK: Record<Status, number> = { TRIGGERED: 0, READY: 1, WATCH: 2 };
/**
 * How good a setup is, for ordering only (weights: `cfg.score`): the candle closed well clear of the line,
 * a clean box, some reward:risk to Target 1, the same box on other timeframes, less for an exhausted line
 * or a speculative plan.
 */
export function setupScore(s: Signal, cfg: PotterConfig = POTTER_CONFIG): number {
  const w = cfg.score;
  const strong = s.status === "TRIGGERED" && Math.abs(s.trigger - s.stop) > (w.strongCloseAtr + cfg.stopRoomAtr) * s.box.atr;
  const standard = Math.min(s.topTouches, s.floorTouches) >= cfg.standardContacts; // three bounces on both lines: "standard issue"
  return (strong ? w.strongClose : 0) + (standard ? w.standard : 0) + (s.quality === "CLEAN" ? w.clean : 0)
    + w.rr * Math.min(Math.max(s.rr1 ?? 0, 0), w.rrCap) + w.sameBox * Math.min(s.sameBoxOn.length, w.sameBoxCap)
    + (s.flags.some((f) => f.startsWith("Empty space")) ? w.space : 0)
    + (cfg.swingTfs.includes(s.tf) ? w.swingTf : 0) + (s.flags.some((f) => f.startsWith("With the ")) ? w.withSwing : 0) - (s.flags.some((f) => f.startsWith("Against the ")) ? w.againstSwing : 0)
    - (s.flags.includes("Away from the empty space") ? w.away : 0)
    - (s.flags.some((f) => f.includes("exhausted")) ? w.exhausted : 0) - (s.flags.includes("SPECULATIVE") ? w.speculative : 0);
}

/** Absolute distance from the newest price to the entry; READY and WATCH use it to show what may fire next. */
export function entryDistancePct(s: Signal): number {
  const live = Number.isFinite(s.live) ? s.live : s.bars.at(-1)?.c;
  return live == null || !(s.trigger > 0) ? Infinity : Math.abs(live - s.trigger) / s.trigger * 100;
}

/** Fired first by quality; Ready by closest entry (what may fire next); Watch by quality, then closest. Timeframe breaks ties. */
export function rankSignals(list: Signal[]): Signal[] {
  return list.slice().sort((a, b) =>
    STATUS_RANK[a.status] - STATUS_RANK[b.status]
    || (a.status === "READY" && b.status === "READY" ? entryDistancePct(a) - entryDistancePct(b) : 0)
    || setupScore(b) - setupScore(a)
    || (a.status === "WATCH" && b.status === "WATCH" ? entryDistancePct(a) - entryDistancePct(b) : 0)
    || TFS.indexOf(a.tf) - TFS.indexOf(b.tf));
}

/** Every fired (TRIGGERED) signal on the given timeframes as one list, best setup first. */
export function firedOn(results: ScanResult[], tfs: readonly Tf[]): Signal[] {
  return rankSignals(results.flatMap((r) => r.signals.filter((s) => s.status === "TRIGGERED" && tfs.includes(s.tf))));
}

/** One timeframe's signals, ranked; with `status`, only the signals in that state. The three states never overlap. */
export function signalsOn(results: ScanResult[], tf: Tf, status?: Status): Signal[] {
  return rankSignals(results.flatMap((r) => r.signals.filter((s) => s.tf === tf && (!status || s.status === status))));
}

const csvCell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
export function signalsToCsv(list: Signal[]): string {
  const head = ["Ticker", "Timeframe", "Setup", "Status", "Direction", "Box top", "Cost basis", "Box floor", "Touches (top/floor)", "Box quality", "Trigger", "Trigger timeframe", "Stop / invalidation", "Target 1", "Target 2", "Target 3", "Empty space above", "Empty space below", "R/R to T1", "R/R to T2", "Suggested strike", "Suggested expiry", "Hedge note", "Flags", "Reason"];
  const rows = list.map((s) => [s.ticker, TF_NAME[s.tf], s.setup, s.status, s.dir, fmt(s.top), fmt(s.cb), fmt(s.floor), `${s.topTouches}/${s.floorTouches}`, s.quality, fmt(s.trigger), TF_NAME[s.triggerTf], s.stopText,
    ...[0, 1, 2].map((i) => (s.targets[i] ? `${fmt(s.targets[i]!.price)} (${s.targets[i]!.label})` : "")), s.spaceAbove, s.spaceBelow, s.rr1 ?? "", s.rr2 ?? "", s.strike, s.expiry, s.hedge, s.flags.join("; "), s.reason]);
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}
