// The FoELYDPot page: one ticker read three ways (Focused, EllyD, Potter), each on its own candle
// size, all built from 5-minute bars. Display only: every level, entry and box comes from the
// strategy engines; nothing here decides a trade.
import { DEFAULT_SETTINGS, ELLY_CONFIG } from "./elly/config";
import { analyze, et, type Analysis, type EBar } from "./elly/engine";
import { dailyZones, withZoneHistory, ZONE_RULES, type ZBar, type Zone } from "./zones";
import { aggregate, analyzeTf, applyHourlyEntries, type Bar, type Signal, type Structure, type Tf, type TfBar } from "./potter/engine";

export const TRIO = {
  /** Candle sizes (minutes) each chart offers, and the one it opens on. */
  focused: { choices: [5, 10, 15], initial: 15 },
  elly: { choices: [5, 10, 15], initial: 10 },
  /** 120 = the 2-hour candles of the Potter page, built from its hourly history. */
  potter: { choices: [10, 15, 30, 120], initial: 30 },
  /** Focused's three moving averages. */
  focusedEmas: [13, 48, 200],
  /** The Potter chart shows at most this many candles, and this many before the box begins. */
  potterShow: 110, potterLead: 6,
} as const;
/** "15 min", "2 hr". */
export const sizeWord = (m: number) => (m >= 60 ? `${m / 60} hr` : `${m} min`);
export type Panel = "focused" | "elly" | "potter";
export type Sizes = Record<Panel, number>;
export const INITIAL_SIZES: Sizes = { focused: TRIO.focused.initial, elly: TRIO.elly.initial, potter: TRIO.potter.initial };
/** Candle sizes every chart offers, for the "all charts" shortcut. */
export const SHARED_SIZES: number[] = TRIO.focused.choices.filter((m) => (TRIO.elly.choices as readonly number[]).includes(m) && (TRIO.potter.choices as readonly number[]).includes(m));
export function cleanSizes(saved: unknown): Sizes {
  const s = saved && typeof saved === "object" ? (saved as Record<string, unknown>) : {};
  const pick = (panel: Panel) => { const v = s[panel]; return typeof v === "number" && (TRIO[panel].choices as readonly number[]).includes(v) ? v : TRIO[panel].initial; };
  return { focused: pick("focused"), elly: pick("elly"), potter: pick("potter") };
}

export type Candle = EBar & { day: string; min: number };
export type Levels = { PDH: number | null; PDL: number | null; PMH: number | null; PML: number | null };
const C = ELLY_CONFIG;

/** Candles of `minutes` cut on the New York clock (09:30, 09:45…), one day never running into the next. */
export function candlesOf(bars: readonly EBar[], minutes: number): Candle[] {
  const out: Candle[] = [];
  for (const b of bars) {
    const { day, min } = et(b.t), start = Math.floor(min / minutes) * minutes, last = out[out.length - 1];
    if (last && last.day === day && last.min === start) {
      if (b.h > last.h) last.h = b.h;
      if (b.l < last.l) last.l = b.l;
      last.c = b.c;
      if (b.v != null) last.v = (last.v ?? 0) + b.v;
    } else out.push({ t: b.t - (b.t % 60) - (min - start) * 60, o: b.o, h: b.h, l: b.l, c: b.c, ...(b.v != null ? { v: b.v } : {}), day, min: start });
  }
  return out;
}

/** An EMA that starts on the first value, as Focused and EllyD both count it. */
export function emaOf(values: readonly number[], period: number): number[] {
  const k = 2 / (period + 1), out: number[] = [];
  let prev = values[0] ?? 0;
  for (const v of values) { prev = out.length ? v * k + prev * (1 - k) : v; out.push(prev); }
  return out;
}

const inSession = (min: number) => min >= C.open && min < C.close;
/** After-hours bars are never a ticker's newest price: the feed ends on its last premarket or regular bar. */
export function withoutAfterHours(five: readonly EBar[]): EBar[] {
  let last = five.length - 1;
  while (last >= 0) { const m = et(five[last]!.t).min; if (m >= C.pmStart && m < C.close) break; last--; }
  return five.slice(0, last + 1);
}
/** The newest day with regular-session prices: today once the bell has rung, the last session before it. */
export function sessionDay(five: readonly EBar[]): string | null {
  for (let i = five.length - 1; i >= 0; i--) { const e = et(five[i]!.t); if (inSession(e.min)) return e.day; }
  return null;
}

export type FocusedView = { day: string | null; bars: Candle[]; emas: number[][]; levels: Levels; price: number | null; zones: Zone[] };
/**
 * Focused's chart: the session's candles with the 13 / 48 / 200 EMA, the four levels and the daily
 * zones. The zones always read confirmed 15-minute candles (closed by `nowSec`), whatever size is
 * drawn, with older sessions from `history` (`loadZoneHistory`).
 */
export function focusedView(fiveMin: readonly EBar[], daily: readonly EBar[], minutes: number, history: readonly ZBar[] = [], nowSec = Infinity): FocusedView {
  const five = withoutAfterHours(fiveMin), day = sessionDay(five);
  const levels: Levels = { PDH: null, PDL: null, PMH: null, PML: null };
  if (!day) return { day, bars: [], emas: [], levels, price: null, zones: [] };
  const upTo = five.filter((b) => et(b.t).day <= day);
  const all = candlesOf(upTo, minutes), closes = all.map((b) => b.c);
  const emaAll = TRIO.focusedEmas.map((p) => emaOf(closes, p));
  const keep = all.map((b, i) => (b.day === day && inSession(b.min) ? i : -1)).filter((i) => i >= 0);
  // Yesterday's range from the exchange's daily bar, else from the last regular session in the feed.
  const prev = daily.filter((d) => et(d.t).day < day).at(-1);
  if (prev) { levels.PDH = prev.h; levels.PDL = prev.l; }
  else {
    const before = upTo.filter((b) => { const e = et(b.t); return e.day < day && inSession(e.min); }), last = before.at(-1);
    const same = last ? before.filter((b) => et(b.t).day === et(last.t).day) : [];
    if (same.length) { levels.PDH = Math.max(...same.map((b) => b.h)); levels.PDL = Math.min(...same.map((b) => b.l)); }
  }
  for (const b of upTo) {
    const e = et(b.t);
    if (e.day !== day || e.min < C.pmStart || e.min >= C.open) continue;
    levels.PMH = Math.max(levels.PMH ?? b.h, b.h); levels.PML = Math.min(levels.PML ?? b.l, b.l);
  }
  const quarters = candlesOf(upTo.filter((b) => inSession(et(b.t).min)), ZONE_RULES.candleSec / 60).filter((b) => b.t + ZONE_RULES.candleSec <= nowSec);
  const live: ZBar[] = quarters.map((q) => ({ t: q.t, o: q.o, h: q.h, l: q.l, c: q.c, day: q.day }));
  // Extended hours on: the candle after a session's last one is its first after-hours 15-minute candle.
  for (const late of candlesOf(upTo.filter((b) => et(b.t).min >= C.close), ZONE_RULES.candleSec / 60)) {
    const last = live.filter((q) => q.day === late.day).at(-1);
    if (last && !last.next && late.t > last.t && late.t + ZONE_RULES.candleSec <= nowSec) last.next = { o: late.o, c: late.c };
  }
  const zones = dailyZones(withZoneHistory(history, live), day, { high: levels.PDH, low: levels.PDL });
  return { day, bars: keep.map((i) => all[i]!), emas: emaAll.map((e) => keep.map((i) => e[i]!)), levels, price: upTo.at(-1)?.c ?? null, zones };
}

export type Entry = { i: number; up: boolean; price: number; at: number };
export type EllyView = { day: string | null; a: Analysis; bars: Candle[]; e8: number[]; e21: number[]; vwap: (number | null)[]; entries: Entry[] };
/**
 * EllyD's chart. The rules always read 10-minute candles (`analyze`); on 5 or 15 minutes the same
 * session, levels and entries are drawn on the other candle size, with the EMAs counted on it.
 */
export function ellyView(symbol: string, fiveMin: readonly EBar[], daily: readonly EBar[], minutes: number): EllyView {
  const day = sessionDay(withoutAfterHours(fiveMin));
  // Before the bell the newest session is yesterday's: the rules are read as of its close.
  const five = day ? fiveMin.filter((b) => et(b.t).day <= day) : [...fiveMin];
  const a = analyze({ symbol, fiveMin: five, daily: [...daily], settings: DEFAULT_SETTINGS });
  let bars: Candle[], e8: number[], e21: number[], vwap: (number | null)[];
  if (minutes === 10) {
    bars = a.candles.map((b) => ({ ...b, ...et(b.t) }));
    e8 = a.candles.map((b) => b.e8); e21 = a.candles.map((b) => b.e21); vwap = a.candles.map((b) => b.vwap);
  } else {
    const used = withoutAfterHours(five).filter((b) => et(b.t).min >= C.pmStart);
    const all = candlesOf(used, minutes), closes = all.map((b) => b.c);
    const f = emaOf(closes, C.emaFast), m = emaOf(closes, C.emaMid);
    const keep = all.map((b, i) => (b.day === day && inSession(b.min) ? i : -1)).filter((i) => i >= 0);
    bars = keep.map((i) => all[i]!); e8 = keep.map((i) => f[i]!); e21 = keep.map((i) => m[i]!);
    // Session VWAP from the 5-minute bars, read at the end of each candle.
    let pv = 0, vol = 0, at = 0;
    const session = used.filter((b) => { const e = et(b.t); return e.day === day && inSession(e.min); });
    vwap = bars.map((b) => {
      const end = b.t + minutes * 60;
      while (at < session.length && session[at]!.t < end) { const s = session[at++]!; if (s.v) { pv += ((s.h + s.l + s.c) / 3) * s.v; vol += s.v; } }
      return vol > 0 ? pv / vol : null;
    });
  }
  const entries = a.alerts.flatMap((al): Entry[] => {
    if (al.kind !== "TRIGGER" || !al.plan) return [];
    const i = bars.findIndex((b) => al.t >= b.t && al.t < b.t + minutes * 60);
    return i >= 0 ? [{ i, up: al.plan.dir === "LONG", price: al.plan.entry, at: al.t }] : [];
  });
  return { day, a, bars, e8, e21, vwap, entries };
}

export type PotterView = { bars: TfBar[]; from: number; box: Structure | null; state: "BOX" | "RANGE" | "VOID" | "NONE"; signal: Signal | null; price: number | null };
/** Candles of `minutes` with their closing time, cut as the Potter engine cuts its own. */
export function potterBars(bars: readonly Bar[], minutes: number): TfBar[] {
  const sec = minutes * 60, out: TfBar[] = [];
  for (const b of bars) {
    const k = Math.floor(b.t / sec), last = out[out.length - 1];
    if (last && last.end === (k + 1) * sec) { if (b.h > last.h) last.h = b.h; if (b.l < last.l) last.l = b.l; last.c = b.c; }
    else out.push({ t: k * sec, o: b.o, h: b.h, l: b.l, c: b.c, end: (k + 1) * sec });
  }
  return out;
}
/**
 * Potter's chart: the engine's own box on candles of `minutes` (closed candles only, extended hours
 * included), with the entry the 1H close confirms. `bars` are cleaned 5-minute bars; from an hour up
 * the candles are cut as the Potter page cuts them (`aggregate`), from `history` (hourly bars with the
 * live bars on the end).
 */
export function potterView(symbol: string, bars: readonly Bar[], minutes: number, nowSec: number, history: readonly Bar[] = bars): PotterView {
  const hours = minutes >= 60, src = hours ? history : bars;
  const closed = (hours ? aggregate([...src], "2H") : potterBars(bars, minutes)).filter((b) => b.end <= nowSec), price = bars.at(-1)?.c ?? null;
  if (closed.length < 20 || price == null) return { bars: closed, from: 0, box: null, state: "NONE", signal: null, price };
  // The engine only names the candle size in its wording, which this page never shows.
  const label: Tf = hours ? "2H" : minutes >= 30 ? "30m" : "15m";
  const an = analyzeTf(symbol, label, closed, price);
  applyHourlyEntries(symbol, [an], aggregate([...src], "1H").filter((b) => b.end <= nowSec), price);
  const n = an.bars.length, box = an.box;
  const lead = box ? Math.min(box.impulse?.fromI ?? box.startI, box.startI) - TRIO.potterLead : n - 60;
  const from = Math.max(0, n - TRIO.potterShow, Math.min(lead, n - 40));
  return { bars: an.bars, from, box, state: an.state === "UNBOXABLE" ? "NONE" : an.state, signal: an.signal, price };
}

/**
 * Seconds until the candle now forming closes, on the New York clock (2-hour candles close on even
 * hours, as the Potter page cuts them); null outside the hours the chart's candles trade in
 * (`ext`: Potter's extended hours, 04:00-20:00; otherwise the regular session) and on weekends.
 */
export function candleClosesIn(nowSec: number, minutes: number, ext = false): number | null {
  const e = et(nowSec), from = ext ? C.pmStart : C.open, to = ext ? 1200 : C.close;
  if (e.dow < 1 || e.dow > 5 || e.min < from || e.min >= to) return null;
  const sec = e.min * 60 + (Math.floor(nowSec) % 60), period = minutes * 60;
  return period - (sec % period);
}
