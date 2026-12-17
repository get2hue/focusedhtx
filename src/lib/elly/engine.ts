// The LE Model (EllyD): four levels, a break, then the pullback entry. Everything runs on 10-minute
// candles built from 5-minute bars; each 5-minute bar is one "live" step, so a tap fires without
// waiting for the 10-minute close. No lookahead: a step reads only bars up to itself.
import { ELLY_CONFIG as C, type Settings } from "./config";

export type EBar = { t: number; o: number; h: number; l: number; c: number; v?: number };
export type Dir = "LONG" | "SHORT";
export type State = "CHOP" | "WATCH" | "READY" | "TRIGGERED" | "DONE";
export type LevelName = "PMH" | "PML" | "PDH" | "PDL";
export type TriggerType = "L" | "E" | "3M";
export type Plan = {
  dir: Dir; trigger: TriggerType; entry: number; level: LevelName; levelPrice: number;
  stop: number; risk: number; t1: number; t2: number | null; rr: number; aPlus: boolean;
  size: "Full size" | "Half size"; scaleOut: string;
};
export type AlertKind = "TRIGGER" | "STOP_MOVED" | "TARGET1" | "SCALE" | "TARGET2" | "RUNNER_EXIT" | "STOPPED" | "STATE";
export type Alert = { id: string; symbol: string; t: number; kind: AlertKind; dir: Dir | null; text: string; plan?: Plan };
export type Side = { t: number; side: number };
export type DayType = "INSIDE" | "OUTSIDE_BULL" | "OUTSIDE_BEAR" | "OUTSIDE_BOTH";
export type ChartBar = EBar & { e8: number; e20: number; e21: number; vwap: number | null };
export type Analysis = {
  symbol: string; price: number | null; state: State; dir: Dir | null; reason: string;
  levels: Record<LevelName, number | null>;
  /** The level broken last, and when its 10-minute candle closed (seconds). */
  broken: { name: LevelName; price: number; at: number } | null;
  ema8: number | null; ema20: number | null; ema21: number | null; vwap: number | null;
  nearest: { name: LevelName; price: number } | null;
  dayType: DayType | null; rr: number | null; aPlus: boolean; plan: Plan | null;
  hod: number | null; lod: number | null; stopOuts: number; premarket: boolean;
  alerts: Alert[]; candles: ChartBar[]; sides: Side[]; updated: number | null;
};
export type Args = {
  symbol: string; fiveMin: EBar[]; daily: EBar[]; oneMin?: EBar[];
  /** SPY and QQQ's side of their own 8 EMA over time (index alignment). */
  index?: { spy: Side[]; qqq: Side[] };
  settings: Settings;
  /** Account lockout (Three Trade Rule, daily loss, give-back): no alert at or after this time. */
  doneAt?: number | null;
};

const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" });
const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const etCache = new Map<number, { day: string; min: number; dow: number }>();
/** New York calendar day, minutes after midnight and weekday of a moment (seconds). */
export function et(t: number): { day: string; min: number; dow: number } {
  const hit = etCache.get(t);
  if (hit) return hit;
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(new Date(t * 1000))) p[part.type] = part.value;
  const out = { day: `${p["year"]}-${p["month"]}-${p["day"]}`, min: Number(p["hour"]) * 60 + Number(p["minute"]), dow: DOW[p["weekday"] ?? ""] ?? 0 };
  if (etCache.size > 60000) etCache.clear();
  etCache.set(t, out);
  return out;
}
export const clock = (t: number) => { const m = et(t).min; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

/** An EMA that can be read "live" with the forming candle's price, then committed at the close. */
function liveEma(period: number) {
  let prev: number | null = null;
  const k = 2 / (period + 1);
  return {
    live: (c: number) => (prev == null ? c : prev + k * (c - prev)),
    commit: (c: number) => { prev = prev == null ? c : prev + k * (c - prev); },
  };
}
const tolOf = (price: number) => Math.max(C.tolMin, price * C.tolPct);
const px = (n: number) => n.toFixed(2);
const UP: LevelName[] = ["PMH", "PDH"], DOWN: LevelName[] = ["PML", "PDL"];
const sideAt = (series: Side[] | undefined, t: number): number => {
  if (!series) return 0;
  let side = 0;
  for (const s of series) { if (s.t > t) break; side = s.side; }
  return side;
};

const SCALE_TEXT: Record<Settings["scaleOut"], string> = {
  HALF: "sell 1/2",
  TWO_THIRDS: "sell 2 of 3",
  THIRDS: "sell 1/3, another 1/3 at the next candle extreme, trail the last 1/3",
};

type ThreeMin = { t: number; s: 1 | -1; level: LevelName; price: number };
/** The open-only 3-minute trigger: a 3m body close through the level, then a tap of the 3m 8 EMA. */
export function threeMinTaps(oneMin: EBar[], level: (n: LevelName) => number | null, today: string): ThreeMin[] {
  const out: ThreeMin[] = [], e = liveEma(C.emaFast), broke: Partial<Record<LevelName, boolean>> = {}, fired: Record<string, boolean> = {};
  let cur: EBar | null = null, prevClose: number | null = null;
  for (const b of oneMin) {
    const { day, min } = et(b.t);
    if (day !== today || min < C.pmStart || min >= C.threeMinEntryEnd) continue;
    const bucket = Math.floor(b.t / 180) * 180;
    if (!cur || cur.t !== bucket) {
      if (cur) {
        e.commit(cur.c);
        const m = et(cur.t).min, tol = tolOf(cur.c);
        if (m >= C.open && m < C.threeMinBreakEnd) {
          for (const [names, s] of [[UP, 1], [DOWN, -1]] as const) for (const n of names) {
            const L = level(n);
            // The body must close through: a wick beyond the level does not count.
            if (L != null && !broke[n] && s * (cur.c - L) > tol && prevClose != null && s * (prevClose - L) <= tol) broke[n] = true;
          }
        }
        prevClose = cur.c;
      }
      cur = { t: bucket, o: b.o, h: b.h, l: b.l, c: b.c };
    } else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; }
    if (min < C.open) continue;
    const ema = e.live(cur.c), tol = tolOf(b.c);
    for (const [names, s] of [[UP, 1], [DOWN, -1]] as const) {
      const n = names.find((x) => broke[x]), L = n ? level(n) : null;
      if (!n || L == null || fired[s]) continue;
      const adverse = s > 0 ? b.l : b.h;
      if (s * (adverse - ema) <= tol && s * (b.c - ema) > 0 && s * (b.c - L) > -tol) { out.push({ t: b.t, s, level: n, price: b.c }); fired[s] = true; }
    }
  }
  return out;
}

type Pos = { s: 1 | -1; entry: number; stop: number; t1: number; t2: number | null; scaled: boolean; t2Hit: boolean; thirdsLeft: boolean; scaleCandle: number; plan: Plan };

export function analyze({ symbol, fiveMin, daily, oneMin, index, settings: S, doneAt }: Args): Analysis {
  const empty: Analysis = {
    symbol, price: null, state: "CHOP", dir: null, reason: "No prices yet", levels: { PMH: null, PML: null, PDH: null, PDL: null }, broken: null,
    ema8: null, ema20: null, ema21: null, vwap: null, nearest: null, dayType: null, rr: null, aPlus: false, plan: null, hod: null, lod: null, stopOuts: 0, premarket: false,
    alerts: [], candles: [], sides: [], updated: null,
  };
  // The newest price is the last premarket or regular-session bar: after-hours trading (an earnings
  // move after the bell) is never the price, the day or the state of a ticker.
  let lastAt = fiveMin.length - 1;
  while (lastAt >= 0) { const m = et(fiveMin[lastAt]!.t).min; if (m >= C.pmStart && m < C.close) break; lastAt--; }
  const lastBar = fiveMin[lastAt];
  if (!lastBar) return empty;
  const today = et(lastBar.t).day;

  // Previous regular-session high/low: the exchange's daily bar, else yesterday's regular 5-minute bars.
  const lv: Record<LevelName, number | null> = { PMH: null, PML: null, PDH: null, PDL: null };
  const past = daily.filter((d) => et(d.t).day < today);
  const prevDay = past[past.length - 1];
  if (prevDay) { lv.PDH = prevDay.h; lv.PDL = prevDay.l; }
  else {
    let day = "";
    for (const b of fiveMin) {
      const e = et(b.t);
      if (e.day >= today || e.min < C.open || e.min >= C.close) continue;
      if (e.day !== day) { day = e.day; lv.PDH = b.h; lv.PDL = b.l; } else { lv.PDH = Math.max(lv.PDH ?? b.h, b.h); lv.PDL = Math.min(lv.PDL ?? b.l, b.l); }
    }
  }
  // Premarket high/low: 04:00–09:30 ET only.
  for (const b of fiveMin) {
    const e = et(b.t);
    if (e.day !== today || e.min < C.pmStart || e.min >= C.open) continue;
    lv.PMH = Math.max(lv.PMH ?? b.h, b.h); lv.PML = Math.min(lv.PML ?? b.l, b.l);
  }
  const level = (n: LevelName) => lv[n];

  // G8 Rule of Threes, from completed daily candles.
  const last3 = past.slice(-3);
  const green3 = last3.length === 3 && last3.every((d) => d.c > d.o), red3 = last3.length === 3 && last3.every((d) => d.c < d.o);
  const tightening = last3.length === 3 && last3[0]!.h - last3[0]!.l > last3[1]!.h - last3[1]!.l && last3[1]!.h - last3[1]!.l > last3[2]!.h - last3[2]!.l;

  const taps3 = S.threeMinute && oneMin?.length ? threeMinTaps(oneMin, level, today) : [];
  const e8 = liveEma(C.emaFast), e20 = liveEma(C.emaSlow), e21 = liveEma(C.emaMid), e30 = liveEma(C.emaFast);
  const tens: EBar[] = [], candles: ChartBar[] = [], alerts: Alert[] = [], sides: Side[] = [];
  const breaks: Partial<Record<LevelName, number>> = {};
  let cur: EBar | null = null, cur30: EBar | null = null;
  let hod = -Infinity, lod = Infinity, pv = 0, vol = 0, stopOuts = 0;
  let pos: Pos | null = null, lastPlan: Plan | null = null;
  let state: State = "CHOP", reason = "Waiting for the open", dir: Dir | null = null, lastLogged = "";
  let ema8 = 0, ema20 = 0, ema21 = 0, vwapNow: number | null = null, steps = 0, lastTriggerCandle = -1, rrNow: number | null = null, aPlusNow = false;
  const extended: Record<string, boolean> = {};
  const tap: Record<string, { ext: number; first: number; last: number } | null> = {};
  const push = (t: number, kind: AlertKind, d: Dir | null, text: string, plan?: Plan) => {
    if (doneAt != null && t >= doneAt) return;
    alerts.push({ id: `${symbol}-${t}-${kind}-${alerts.length}`, symbol, t, kind, dir: d, text, ...(plan ? { plan } : {}) });
  };

  /** A level breaks when a finished regular-session 10-minute candle closes beyond its band after price
   *  traded at or behind it this session (an overnight gap over a level is not a break). A close back
   *  through the band voids the break. */
  const onClose = (done: EBar) => {
    const tol = tolOf(done.c);
    for (const [names, s] of [[UP, 1], [DOWN, -1]] as const) for (const n of names) {
      const L = lv[n];
      if (L == null) continue;
      if (breaks[n] == null) {
        const touched = s > 0 ? lod <= L + tol : hod >= L - tol;
        if (touched && s * (done.c - L) > tol) breaks[n] = done.t;
      } else if (s * (done.c - L) < -tol) delete breaks[n];
    }
  };

  for (let i = 0; i <= lastAt; i++) {
    const b = fiveMin[i]!;
    const { day, min } = et(b.t);
    if (min < C.pmStart || min >= 1200) continue;
    const bucket = Math.floor(b.t / 600) * 600;
    if (!cur || cur.t !== bucket) {
      if (cur) {
        const done: EBar = cur, at = et(done.t);
        const live8 = e8.live(done.c), live20 = e20.live(done.c), live21 = e21.live(done.c);
        e8.commit(done.c); e20.commit(done.c); e21.commit(done.c); tens.push(done);
        if (at.day === today && at.min >= C.open && at.min < C.close) { candles.push({ ...done, e8: live8, e20: live20, e21: live21, vwap: vwapNow }); onClose(done); }
      }
      cur = { t: bucket, o: b.o, h: b.h, l: b.l, c: b.c };
    } else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; }
    const b30 = Math.floor(b.t / 1800) * 1800;
    if (!cur30 || cur30.t !== b30) { if (cur30) e30.commit(cur30.c); cur30 = { t: b30, o: b.o, h: b.h, l: b.l, c: b.c }; } else cur30.c = b.c;
    ema8 = e8.live(cur.c); ema20 = e20.live(cur.c); ema21 = e21.live(cur.c);
    const ema30 = e30.live(cur30.c);
    sides.push({ t: b.t, side: Math.sign(b.c - ema8) });
    if (day !== today || min < C.open || min >= C.close) continue;

    // ---- one live step of the regular session ----
    steps += 1;
    const price = b.c, tol = tolOf(price), prev10 = tens[tens.length - 1];
    const prevHod = hod, prevLod = lod;
    hod = Math.max(hod, b.h); lod = Math.min(lod, b.l);
    if (b.v) { pv += ((b.h + b.l + b.c) / 3) * b.v; vol += b.v; }
    const vwap = vol > 0 ? pv / vol : null;
    vwapNow = vwap;
    const spy = sideAt(index?.spy, b.t), qqq = sideAt(index?.qqq, b.t);
    let justClosed = false;

    if (pos) {
      const p: Pos = pos, s = p.s, d: Dir = s > 0 ? "LONG" : "SHORT";
      const adverse = s > 0 ? b.l : b.h, fav = s > 0 ? b.h : b.l;
      if (s * (adverse - p.stop) <= 0) {
        push(b.t, "STOPPED", d, p.scaled ? `Runner stopped at ${px(p.stop)}` : `Stopped out at ${px(p.stop)}`);
        if (!p.scaled) stopOuts += 1;
        // The 10-minute candle that took the stop gives no new entry: a bounce inside it is not a held retest.
        pos = null; justClosed = true; lastTriggerCandle = cur.t;
      } else {
        const newExtreme = s > 0 ? b.h > prevHod : b.l < prevLod;
        if (!p.scaled && s * (fav - p.t1) >= 0) {
          p.scaled = true; p.scaleCandle = cur.t; p.thirdsLeft = S.scaleOut === "THIRDS";
          if (s * (p.entry - p.stop) > 0) p.stop = p.entry;
          push(b.t, "TARGET1", d, `Target 1 ${px(p.t1)} reached (${s > 0 ? "new high" : "new low"} of day) — ${SCALE_TEXT[S.scaleOut]}. Runner stop to breakeven ${px(p.entry)}; trail the runner on the 8 EMA.`);
        } else if (p.scaled && p.thirdsLeft && newExtreme && cur.t > p.scaleCandle) {
          p.thirdsLeft = false;
          push(b.t, "SCALE", d, "Next candle extreme — sell another 1/3 and trail the last 1/3.");
        }
        // Candle-by-candle trail: each new high/low of day pulls the stop to the previous 10-minute candle.
        if (newExtreme && prev10) {
          const ns = s > 0 ? prev10.l : prev10.h;
          if (s * (ns - p.stop) > 0 && s * (price - ns) > 0) { p.stop = ns; push(b.t, "STOP_MOVED", d, `Stop moved to ${px(ns)} (previous 10m candle ${s > 0 ? "low" : "high"})`); }
        }
        if (p.t2 != null && !p.t2Hit && s * (fav - p.t2) >= 0) { p.t2Hit = true; push(b.t, "TARGET2", d, `Target 2 ${px(p.t2)} reached`); }
        // Runner exit: a whole 5 minutes on the wrong side of the 8 EMA. A single wick through it does not count.
        if (p.scaled && (s > 0 ? b.h < ema8 : b.l > ema8)) { push(b.t, "RUNNER_EXIT", d, `Exit the runner — 5 minutes ${s > 0 ? "below" : "above"} the 8 EMA (${px(ema8)})`); pos = null; justClosed = true; }
      }
    }

    // ---- gates ----
    // A level is behind the trade only once a finished 10-minute candle closed beyond it (a recorded break), or the
    // session gapped over it and has never traded back to it. The newest price sitting past it is not a break.
    const cleared = (n: LevelName, s: 1 | -1): boolean => {
      if (breaks[n] != null) return true;
      const L = lv[n]!;
      return candles.length > 0 && (s > 0 ? lod > L + tol : hod < L - tol);
    };
    const usable = (s: 1 | -1): LevelName[] => {
      const names = s > 0 ? UP : DOWN;
      const got = names.filter((n) => breaks[n] != null && (S.levelSet !== "PD_ONLY" || n === names[1]));
      if (!got.length) return [];
      // ALL4: both the PM and the PD level must be cleared in the trade direction.
      // The early pass (`Settings.early`) opens on the first broken level alone.
      if (S.levelSet === "ALL4" && !S.early && names.some((n) => lv[n] == null || s * (price - lv[n]!) < -tol || !cleared(n, s))) return [];
      return got;
    };
    const dirBlock = (s: 1 | -1): string | null => {
      if (S.gates.ruleOfThrees) {
        if (s > 0 && green3) return "3 green days in a row — no calls";
        if (s < 0 && red3) return "3 red days in a row — no puts";
        if (tightening) return "Daily ranges are tightening";
      }
      if (S.gates.indexSanity && spy === -s && qqq === -s) return "SPY and QQQ are both against it";
      if (S.tango && s * (price - ema30) <= 0) return "30m does not agree (Tango)";
      if (S.earlyStack && (s * (price - ema20) <= 0 || (vwap != null && s * (price - vwap) <= 0))) return "Wrong side of the 20 EMA / VWAP";
      if (S.mode === "ZERO_DTE") {
        if (!(C.indices as readonly string[]).includes(symbol)) return "0DTE mode: indices only";
        if (min >= C.zeroDteEnd) return "0DTE mode: nothing after 12:30";
      }
      return null;
    };
    const outside = (s: 1 | -1) => (s > 0 ? lv.PDH != null && hod > lv.PDH : lv.PDL != null && lod < lv.PDL);
    const aPlus = (s: 1 | -1) => outside(s) && spy === s && qqq === s && (!S.tango || s * (price - ema30) > 0);
    const nextLevel = (s: 1 | -1, from: number): number | null => {
      const beyond = (Object.values(lv).filter((x): x is number => x != null && s * (x - from) > tol)).sort((x, y) => s * (x - y));
      return beyond[0] ?? null;
    };
    const stopFor = (s: 1 | -1, entry: number): number => {
      // Stop = previous completed 10m candle's low/high. In a pullback that candle can sit on the wrong
      // side of the entry; then the tap candle's own extreme is the stop (the spec's stop is a price level).
      let stop = prev10 ? (s > 0 ? prev10.l : prev10.h) : s > 0 ? cur!.l : cur!.h;
      if (s * (entry - stop) <= tol / 2) stop = s > 0 ? cur!.l : cur!.h;
      if (s * (entry - stop) <= tol / 2) stop = entry - s * tol;
      return stop;
    };
    const target1 = (s: 1 | -1, entry: number): number | null => {
      const extreme = s > 0 ? hod : lod;
      return s * (extreme - entry) > tol ? extreme : nextLevel(s, entry);
    };

    const up = usable(1), down = usable(-1);
    const latest = (names: LevelName[]) => Math.max(...names.map((n) => breaks[n] ?? 0));
    const s: 1 | -1 | 0 = up.length && down.length ? (latest(up) >= latest(down) ? 1 : -1) : up.length ? 1 : down.length ? -1 : 0;
    const names = s > 0 ? up : s < 0 ? down : [];
    const middle = S.levelSet !== "PD_ONLY" && lv.PMH != null && lv.PML != null && price <= lv.PMH && price >= lv.PML;
    const inside = lv.PDH != null && lv.PDL != null && hod <= lv.PDH && lod >= lv.PDL;
    let block: string | null = null;
    rrNow = null; aPlusNow = false;
    if ((doneAt != null && b.t >= doneAt) || stopOuts >= C.stopOutsPerSymbol) { state = "DONE"; dir = null; reason = stopOuts >= C.stopOutsPerSymbol ? "2 stop-outs on this ticker — done for the day" : "Done for the day"; }
    else if (pos) { state = "TRIGGERED"; dir = pos.s > 0 ? "LONG" : "SHORT"; reason = `In the trade — stop ${px(pos.stop)}`; rrNow = pos.plan.rr; aPlusNow = pos.plan.aPlus; }
    else {
      dir = null; state = "CHOP";
      if (S.noTradeDay) reason = "No-trade day (FOMC / CPI / holiday week)";
      else if (lv.PDH == null || lv.PDL == null) reason = "No previous-day levels";
      else if (S.levelSet !== "PD_ONLY" && (lv.PMH == null || lv.PML == null)) reason = "No premarket levels";
      else if (middle) reason = "In the middle — between PMH and PML";
      else if (inside && !S.early) reason = "Inside day — chop";
      else if (!s) reason = "No full level break yet";
      else if ((block = dirBlock(s))) { dir = s > 0 ? "LONG" : "SHORT"; reason = block; }
      else {
        dir = s > 0 ? "LONG" : "SHORT";
        const near = Math.min(Math.abs(price - ema8), ...names.map((n) => Math.abs(price - lv[n]!))) <= price * C.readyPct;
        const trendSide = s * (price - ema8) > 0;
        if (trendSide || near) { state = near ? "READY" : "WATCH"; reason = near ? "Pulling back — watch for the tap" : `Trend formed ${s > 0 ? "above" : "below"} the 8 EMA — wait for the pullback`; }
        else reason = `Lost the 8 EMA — no ${s > 0 ? "calls" : "puts"}`;
        const t1 = target1(s, price), stop = stopFor(s, price);
        rrNow = t1 == null ? null : (s * (t1 - price)) / (s * (price - stop));
        aPlusNow = aPlus(s);
      }
    }

    // ---- entries: only on a pullback, never on the break candle (a break registers at its close) ----
    if (s && !pos && !justClosed && (state === "WATCH" || state === "READY") && cur.t !== lastTriggerCandle && min >= C.noEntryBefore) {
      const adverse = s > 0 ? b.l : b.h;
      // The pullback zone: a wick that comes this close to the 8 EMA is the tap, it need not touch the line.
      const zone = Math.max(tol, price * C.tapPct);
      if (s * (adverse - ema8) > Math.max(price * C.extendPct, 2 * zone)) { extended[s] = true; tap[s] = null; }
      const tp = tap[s];
      if (tp && i - tp.last > C.tapSteps) tap[s] = null;
      let cand: { type: TriggerType; level: LevelName; entry: number } | null = null, veto = "";
      const maxDist = (price * S.emaMaxDistPct) / 100;
      // L: the retest of a broken level holds (wick into the band, price back out).
      for (const n of names) {
        const L = lv[n]!;
        const tapped = s > 0 ? cur.l <= L + tol : cur.h >= L - tol, held = s * (price - L) > tol && (s > 0 ? cur.l >= L - 2 * tol : cur.h <= L + 2 * tol);
        if (!tapped || !held || s * (price - ema8) <= 0) continue;
        if (Math.abs(ema8 - L) > maxDist) { veto = `Retest of ${n} with the 8 EMA still far away`; continue; }
        cand = { type: "L", level: n, entry: price }; break;
      }
      // E: after being extended, price taps the 8 EMA; long needs the first higher low, short a rejection wick.
      if (!cand && extended[s] && !(S.gates.afternoonEmaBan && min >= C.emaBanFrom && min < C.emaBanTo)) {
        const t0 = tap[s];
        const lvl = names.slice().sort((x, y) => (breaks[y] ?? 0) - (breaks[x] ?? 0))[0]!;
        if (s > 0) {
          if (t0 && i > t0.first && b.l > t0.ext && price > ema8) cand = { type: "E", level: lvl, entry: price };
        } else if (b.h >= ema8 - zone && price < ema8 && cur.h - Math.max(cur.o, price) >= C.rejectWickShare * (cur.h - cur.l)) cand = { type: "E", level: lvl, entry: price };
      }
      if (s * (adverse - ema8) <= zone) { const t0 = tap[s]; tap[s] = t0 ? { ext: s > 0 ? Math.min(t0.ext, adverse) : Math.max(t0.ext, adverse), first: t0.first, last: i } : { ext: adverse, first: i, last: i }; }
      // 3M: open only, from the 1-minute feed.
      if (!cand) {
        const c3 = taps3.find((x) => x.s === s && x.t >= b.t && x.t < b.t + 300 && (S.levelSet !== "PD_ONLY" || x.level === (s > 0 ? "PDH" : "PDL")));
        if (c3) cand = { type: "3M", level: c3.level, entry: c3.price };
      }
      if (cand && prev10) {
        // Vetoes at the entry candle.
        const range = cur.h - cur.l, recent = tens.slice(-C.rangeLookback), avg = recent.reduce((sum, c) => sum + (c.h - c.l), 0) / (recent.length || 1);
        const body = [Math.min(cur.o, price), Math.max(cur.o, price)] as const, pBody = [Math.min(prev10.o, prev10.c), Math.max(prev10.o, prev10.c)] as const;
        const engulf = s * (price - cur.o) < 0 && body[0] <= pBody[0] && body[1] >= pBody[1] && s * (prev10.c - prev10.o) > 0 && body[1] - body[0] > 0;
        const giant = avg > 0 && range >= C.giantRangeMult * avg && Math.max(cur.h - body[1], body[0] - cur.l) >= C.giantWickShare * range;
        const stop = stopFor(s, cand.entry), t1 = target1(s, cand.entry), risk = s * (cand.entry - stop);
        const rr = t1 == null ? 0 : (s * (t1 - cand.entry)) / risk;
        const ap = aPlus(s);
        if (engulf) veto = "Engulfing candle against the trade";
        else if (giant) veto = "Giant wick candle at the entry";
        else if (t1 == null || (S.gates.riskReward && rr < (S.mode === "SCALP" ? C.rrMinScalp : C.rrMin))) veto = `Risk:reward ${rr.toFixed(1)} is too small`;
        else if (S.mode === "ZERO_DTE" && !ap) veto = "0DTE mode: A+ setups only";
        else {
          const d: Dir = s > 0 ? "LONG" : "SHORT";
          const plan: Plan = {
            dir: d, trigger: cand.type, entry: cand.entry, level: cand.level, levelPrice: lv[cand.level]!, stop, risk, t1, t2: nextLevel(s, t1), rr, aPlus: ap,
            size: ap && S.mode !== "ZERO_DTE" ? "Full size" : "Half size", scaleOut: SCALE_TEXT[S.scaleOut],
          };
          const how = cand.type === "L" ? `retest of ${cand.level} ${px(plan.levelPrice)} held` : cand.type === "E" ? `8 EMA tap after the ${cand.level} break — starters now, add full size on the flag break` : `3m close through ${cand.level} and a tap of the 3m 8 EMA`;
          push(b.t, "TRIGGER", d, `${d === "LONG" ? "BUY CALLS" : "BUY PUTS"} ${symbol} at ${px(cand.entry)} — ${how}`, plan);
          pos = { s, entry: cand.entry, stop, t1, t2: plan.t2, scaled: false, t2Hit: false, thirdsLeft: false, scaleCandle: cur.t, plan };
          lastPlan = plan; lastTriggerCandle = cur.t; extended[s] = false; tap[s] = null;
          state = "TRIGGERED"; reason = `${cand.type} entry — stop ${px(stop)}`; rrNow = rr; aPlusNow = ap;
        }
      }
      if (veto && state !== "TRIGGERED") reason = `No entry: ${veto}`;
    }
    const tag = `${state}${dir ?? ""}`;
    if (tag !== lastLogged) {
      if (lastLogged && state !== "TRIGGERED") push(b.t, "STATE", dir, `${state === "CHOP" ? "No trade" : state === "DONE" ? "Done" : state === "WATCH" ? "Watch" : "Ready"}${dir ? ` · ${dir === "LONG" ? "calls" : "puts"}` : ""} — ${reason}`);
      lastLogged = tag;
    }
  }

  const price = lastBar.c;
  if (cur) { const at = et(cur.t); if (at.day === today && at.min >= C.open && at.min < C.close) candles.push({ ...cur, e8: ema8, e20: ema20, e21: ema21, vwap: vwapNow }); }
  const premarket = steps === 0;
  const lastLevel = (Object.keys(breaks) as LevelName[]).sort((a, b) => (breaks[b] ?? 0) - (breaks[a] ?? 0))[0];
  const unbroken = (Object.keys(lv) as LevelName[]).filter((n) => lv[n] != null && breaks[n] == null).sort((a, b) => Math.abs(price - lv[a]!) - Math.abs(price - lv[b]!))[0];
  let dayType: DayType | null = null;
  if (!premarket && lv.PDH != null && lv.PDL != null) dayType = hod > lv.PDH && lod < lv.PDL ? "OUTSIDE_BOTH" : hod > lv.PDH ? "OUTSIDE_BULL" : lod < lv.PDL ? "OUTSIDE_BEAR" : "INSIDE";
  if (premarket) {
    // Premarket view: which side of yesterday's range price is setting up on.
    reason = lv.PDH != null && price > lv.PDH ? "Premarket: above PDH — set up for an outside-day break" : lv.PDL != null && price < lv.PDL ? "Premarket: below PDL — set up for an outside-day break" : "Premarket: inside yesterday's range";
    if (S.noTradeDay) reason = "No-trade day (FOMC / CPI / holiday week)";
    if (doneAt != null) { state = "DONE"; reason = "Done for the day"; }
  }
  return {
    symbol, price, state, dir, reason, levels: lv,
    broken: lastLevel ? { name: lastLevel, price: lv[lastLevel]!, at: (breaks[lastLevel] ?? 0) + 600 } : null,
    ema8, ema20, ema21, vwap: vwapNow, nearest: unbroken ? { name: unbroken, price: lv[unbroken]! } : null,
    dayType, rr: rrNow != null && Number.isFinite(rrNow) ? rrNow : null, aPlus: aPlusNow, plan: state === "TRIGGERED" ? (pos?.plan ?? lastPlan) : null,
    hod: Number.isFinite(hod) ? hod : null, lod: Number.isFinite(lod) ? lod : null, stopOuts, premarket, alerts, candles, sides, updated: lastBar.t,
  };
}

// ---- account rules (G5–G7) ----
export type Trade = { symbol: string; pnl: number; t: number };
export type DayStatus = { done: boolean; doneAt: number | null; reason: string; pnl: number; peak: number; lossLimit: number; giveBackPct: number; sequence: string; symbolDoneAt: Record<string, number> };

/** Three Trade Rule, the −5% daily loss line and the Give-Back Rule, from the trades logged today. */
export function dayStatus(trades: Trade[], accountSize: number, gates: Settings["gates"]): DayStatus {
  let pnl = 0, peak = 0, doneAt: number | null = null, reason = "", seq = "";
  const losses: Record<string, number> = {}, symbolDoneAt: Record<string, number> = {};
  const lossLimit = -(accountSize * C.dailyLossPct) / 100;
  for (const tr of trades) {
    pnl += tr.pnl; peak = Math.max(peak, pnl); seq += tr.pnl >= 0 ? "W" : "L";
    if (tr.pnl < 0) { losses[tr.symbol] = (losses[tr.symbol] ?? 0) + 1; if (losses[tr.symbol] === C.stopOutsPerSymbol) symbolDoneAt[tr.symbol] = tr.t; }
    if (doneAt != null) continue;
    const wins = seq.split("W").length - 1, reds = seq.length - wins;
    let why = "";
    if (gates.threeTrade) {
      if (seq.endsWith("LL")) why = "Three Trade Rule: 2 red trades in a row — done (one optional extra trade at half size; done if it loses)";
      else if (seq.endsWith("LW")) why = "Three Trade Rule: red then green — done";
      else if (wins >= 2 && reds >= 1) why = "Three Trade Rule: 2 wins and 1 loss — done";
    }
    if (!why && gates.dailyLoss && accountSize > 0 && pnl <= lossLimit) why = `Daily loss: down ${C.dailyLossPct}% of the account — done`;
    if (!why && gates.giveBack && peak > 0 && pnl > 0 && pnl < peak * (1 - C.giveBackPct / 100)) why = `Give-Back Rule: gave back more than ${C.giveBackPct}% of the day's peak — done`;
    if (why) { doneAt = tr.t; reason = why; }
  }
  return { done: doneAt != null, doneAt, reason, pnl, peak, lossLimit, giveBackPct: peak > 0 ? Math.max(0, ((peak - pnl) / peak) * 100) : 0, sequence: seq, symbolDoneAt };
}

const RANK: Record<State, number> = { TRIGGERED: 0, READY: 1, WATCH: 2, CHOP: 3, DONE: 4 };
/** Board order: triggered first, then ready, watch, chop. */
export const rankBoard = (rows: Analysis[]): Analysis[] => rows.slice().sort((a, b) => RANK[a.state] - RANK[b.state] || Number(b.aPlus) - Number(a.aPlus));
