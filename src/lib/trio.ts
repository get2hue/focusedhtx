// The FoELYDPot page: one ticker read three ways (Focused, EllyD, Potter), each on its own candle
// size, all built from 5-minute bars. Display only: every level, entry and box comes from the
// strategy engines; nothing here decides a trade.
import { DEFAULT_SETTINGS, ELLY_CONFIG } from "./elly/config";
import { analyze, et, type Analysis, type EBar } from "./elly/engine";
import { dailyZones, withZoneHistory, ZONE_RULES, type ZBar, type Zone } from "./zones";
import { POTTER_CONFIG, type PotterConfig } from "./potter/config";
import { aggregate, analyzeTf, applyHourlyEntries, latestConsolidation, type Bar, type Signal, type Structure, type Tf, type TfBar } from "./potter/engine";

export const TRIO = {
  /** Candle sizes (minutes) each chart offers, and the one it opens on. */
  focused: { choices: [5, 10, 15, 30, 60], initial: 15 },
  elly: { choices: [5, 10, 15, 30, 60], initial: 10 },
  /** 60, 120 and 240 = the 1, 2 and 4-hour candles of the Potter page, built from its hourly history. */
  potter: { choices: [10, 15, 30, 45, 60, 120, 240], initial: 30 },
  /** Focused's three moving averages. */
  focusedEmas: [13, 48, 200],
  /** The Potter chart shows at most this many candles, and this many before the box begins. */
  potterShow: 110, potterLead: 6,
} as const;
/** "15 min", "2 hr". */
export const sizeWord = (m: number) => (m >= 60 ? `${m / 60} hr` : `${m} min`);
export type Panel = "focused" | "elly" | "potter";
export type Sizes = Record<Panel, number>;
/** Watchlist is newest-added first; re-adding an existing symbol never changes its age. */
export function addCombinedTicker(list: string[], symbol: string, capped: boolean, top: string | null = null): string[] {
  if (list.includes(symbol)) return capped ? list.slice(0, 5) : list;
  // The new ticker leads and the one that led the page (`top`) sits second; a capped list then drops its last, first-added ticker.
  const lead = top && list.includes(top) ? [top] : [];
  const next = [symbol, ...lead, ...list.filter((s) => !lead.includes(s))];
  return capped ? next.slice(0, 5) : next;
}
/** The WL watchlist: starring adds a ticker, starring again removes it; past `max` the oldest star drops off. */
export function toggleWatchStar(favs: readonly string[], symbol: string, max = 10): string[] {
  return favs.includes(symbol) ? favs.filter((s) => s !== symbol) : [...favs, symbol].slice(-max);
}
export type CombinedSort = "added" | "leading";
export type CombinedDayMove = { pct: number | null };
/** Card order only: Leading puts the biggest live daily percentage gain first; the watchlist keeps its own order. */
export function sortCombinedTickers(symbols: readonly string[], reads: Readonly<Record<string, CombinedDayMove | undefined>>, sort: CombinedSort): string[] {
  if (sort === "added") return [...symbols];
  return symbols.map((symbol, index) => ({ symbol, index, pct: reads[symbol]?.pct }))
    .sort((a, b) => {
      const aKnown = a.pct != null && Number.isFinite(a.pct), bKnown = b.pct != null && Number.isFinite(b.pct);
      if (!aKnown || !bKnown) return aKnown === bKnown ? a.index - b.index : aKnown ? -1 : 1;
      return b.pct! - a.pct! || a.index - b.index;
    })
    .map((row) => row.symbol);
}
/** A tapped ticker leads the chart rows until another is tapped; the remaining rows keep their chosen sort. */
export function bringTickerFirst(symbols: readonly string[], ticker: string | null): string[] {
  return ticker && symbols.includes(ticker) ? [ticker, ...symbols.filter((s) => s !== ticker)] : [...symbols];
}
export type CombinedGroupRead = {
  priced: number; up: number; down: number; flat: number;
  leader: { symbol: string; pct: number } | null;
  weakest: { symbol: string; pct: number } | null;
};
/** Live breadth and extremes for the selected cards; unloaded prices are never counted as flat. */
export function combinedGroupRead(symbols: readonly string[], reads: Readonly<Record<string, CombinedDayMove | undefined>>): CombinedGroupRead {
  const rows = symbols.flatMap((symbol) => {
    const pct = reads[symbol]?.pct;
    return pct != null && Number.isFinite(pct) ? [{ symbol, pct }] : [];
  });
  const byMove = [...rows].sort((a, b) => b.pct - a.pct);
  return {
    priced: rows.length,
    up: rows.filter((row) => row.pct > 0).length,
    down: rows.filter((row) => row.pct < 0).length,
    flat: rows.filter((row) => row.pct === 0).length,
    leader: byMove[0] ?? null,
    weakest: byMove.at(-1) ?? null,
  };
}
/** Individual mode edits only this ticker; linked mode edits the shared chart size. */
export function combinedCardSizes(shared: Sizes, individual: boolean, own?: Sizes): Sizes {
  return individual && own ? own : shared;
}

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
    const { day, min } = et(b.t);
    // Larger regular-session candles start at the opening bell, never mixing premarket into 09:30.
    const start = minutes >= 30 && min >= C.open && min < C.close
      ? C.open + Math.floor((min - C.open) / minutes) * minutes
      : Math.floor(min / minutes) * minutes;
    const last = out[out.length - 1];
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

export type FocusedView = { day: string | null; bars: Candle[]; emas: number[][]; levels: Levels; price: number | null; confirmedClose: number | null; /** The session's open, then each confirmed 15-minute close: what the legend's level lights read. */ confirmedCloses: number[]; /** The close of the session before, for the day's change. */ prevClose: number | null; zones: Zone[] };
/*FOCUSED_LEVEL_LIGHTS_START*/
export function focusedLevelLights(closes: readonly number[] | number | null, levels: Partial<Levels>): Record<keyof Levels, boolean> {
  // `closes`: the session's open, then each confirmed candle close. A level is lit while the newest close holds beyond it
  // (above a high, below a low), or once a confirmed candle has closed across it today, either way.
  const seq = typeof closes === "number" ? [closes] : closes ?? [], last = seq.length ? seq[seq.length - 1]! : null;
  const crossed = (level: number) => seq.some((c, i) => i > 0 && (seq[i - 1]! - level) * (c - level) < 0);
  const lit = (level: number | null | undefined, high: boolean) => level != null && last != null && ((high ? last > level : last < level) || crossed(level));
  return { PMH: lit(levels.PMH, true), PML: lit(levels.PML, false), PDH: lit(levels.PDH, true), PDL: lit(levels.PDL, false) };
}
/*FOCUSED_LEVEL_LIGHTS_END*/
/**
 * Focused's chart: the session's candles with the 13 / 48 / 200 EMA, the four levels and the daily
 * zones. The zones always read confirmed 15-minute candles (closed by `nowSec`), whatever size is
 * drawn, with older sessions from `history` (`loadZoneHistory`).
 */
export function focusedView(fiveMin: readonly EBar[], daily: readonly EBar[], minutes: number, history: readonly ZBar[] = [], nowSec = Infinity): FocusedView {
  const five = withoutAfterHours(fiveMin), day = sessionDay(five);
  const levels: Levels = { PDH: null, PDL: null, PMH: null, PML: null };
  if (!day) return { day, bars: [], emas: [], levels, price: null, confirmedClose: null, confirmedCloses: [], prevClose: null, zones: [] };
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
  const clock = Number.isFinite(nowSec) ? et(nowSec) : null;
  const sessionFinished = !clock || clock.day > day || (clock.day === day && clock.min >= C.close);
  const zones = dailyZones(withZoneHistory(history, quarters), day, { high: levels.PDH, low: levels.PDL }, sessionFinished);
  return { day, bars: keep.map((i) => all[i]!), emas: emaAll.map((e) => keep.map((i) => e[i]!)), levels, price: upTo.at(-1)?.c ?? null, confirmedClose: quarters.filter(b => b.day === day).at(-1)?.c ?? null, confirmedCloses: closeTrail(quarters.filter((b) => b.day === day)), prevClose: prev?.c ?? null, zones };
}

export type LevelGap = { name: string; p: number; /** Distance from price, in percent of price (always positive). */ pct: number };
export type DayRead = {
  price: number; /** Change since the session before closed, in percent. */ pct: number | null; /** Where price sits against yesterday's range. */ where: string;
  /** Place inside yesterday's range: 0 at PDL, 1 at PDH, beyond them outside it. */ rangePos: number | null; PDH: number | null; PDL: number | null;
  /** The nearest of PDH / PDL / PMH / PML over and under price: the next levels in the way. */ above: LevelGap | null; below: LevelGap | null;
  /** Side of the 13 EMA price is on, on the Focused chart's candle size. */ ema13: "above" | "below" | null;
};
/** One ticker's day at a glance, from the Focused chart's own numbers only (no new signal): price, the day's change, its place against yesterday's range, the next level each way and its side of the 13 EMA. */
export function dayRead(v: Pick<FocusedView, "price" | "prevClose" | "levels"> & { emas?: number[][] }): DayRead | null {
  const { price, prevClose, levels } = v, { PDH, PDL } = levels;
  if (price == null) return null;
  const n = (p: number) => p.toFixed(2);
  const where = PDH != null && price > PDH ? `above PDH ${n(PDH)}` : PDL != null && price < PDL ? `below PDL ${n(PDL)}` : PDH != null && PDL != null ? `inside ${n(PDL)}–${n(PDH)}` : "";
  const named = (["PDH", "PDL", "PMH", "PML"] as const).flatMap((name) => { const p = levels[name]; return p == null ? [] : [{ name, p, pct: (Math.abs(p - price) / price) * 100 }]; });
  const nearest = (side: LevelGap[]) => side.sort((x, y) => x.pct - y.pct)[0] ?? null;
  const e = v.emas?.[0]?.at(-1);
  return {
    price, pct: prevClose ? ((price - prevClose) / prevClose) * 100 : null, where,
    rangePos: PDH != null && PDL != null && PDH > PDL ? (price - PDL) / (PDH - PDL) : null, PDH, PDL,
    above: nearest(named.filter((l) => l.p > price)), below: nearest(named.filter((l) => l.p < price)),
    ema13: e == null || !Number.isFinite(e) ? null : price >= e ? "above" : "below",
  };
}

/** Which way one chart leans; null while it waits. */
export type Lean = "long" | "short" | null;
export type ChartLean = { name: string; lean: Lean };
export type Agreement = { tone: "long" | "short" | "split" | "none"; text: string };
/** The Focused chart leans only once price is beyond yesterday's range (over PDH long, under PDL short). */
export const focusedLean = (price: number | null, levels: Pick<Levels, "PDH" | "PDL">): Lean =>
  price == null ? null : levels.PDH != null && price > levels.PDH ? "long" : levels.PDL != null && price < levels.PDL ? "short" : null;
/** Whether the open charts point the same way: a count of their own leans, never a signal of its own. */
export function agreement(leans: readonly ChartLean[]): Agreement {
  const of = (side: Lean) => leans.filter((l) => l.lean === side).map((l) => l.name), up = of("long"), down = of("short"), n = leans.length;
  if (!up.length && !down.length) return { tone: "none", text: n ? "No chart leans yet" : "" };
  if (up.length && down.length) return { tone: "split", text: `Split · ${up.join(" + ")} long · ${down.join(" + ")} short` };
  const side = up.length ? "long" : "short", names = up.length ? up : down, rest = n - names.length;
  return { tone: side, text: rest ? `${names.join(" + ")} ${side} · ${rest} waiting` : n > 1 ? `All ${n} ${side}` : `${names[0]} ${side}` };
}

export type Entry = { i: number; up: boolean; price: number; at: number };
/** A session's open followed by each of its candle closes. */
const closeTrail = (candles: readonly { o: number; c: number }[]): number[] => (candles[0] ? [candles[0].o, ...candles.map((b) => b.c)] : []);
export type EllyView = { day: string | null; a: Analysis; bars: Candle[]; e8: number[]; e21: number[]; vwap: (number | null)[]; entries: Entry[]; /** Close of the newest finished 10-minute session candle (the candle EllyD's rules read), for the legend's level lights. */ confirmedClose: number | null; /** The session's open, then each finished 10-minute close. */ confirmedCloses: number[] };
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
  const newest = withoutAfterHours(five).at(-1);
  const done = newest ? a.candles.filter((b) => { const e = et(b.t); return e.day === day && inSession(e.min) && b.t + 600 <= newest.t + 300; }) : [];
  return { day, a, bars, e8, e21, vwap, entries, confirmedClose: done.at(-1)?.c ?? null, confirmedCloses: closeTrail(done) };
}

/** `past`: the box drawn is the newest finished one, not a live pick of the engine's; it is drawn over its own candles only. */
export type PotterView = {
  bars: TfBar[]; from: number; box: Structure | null; state: "BOX" | "RANGE" | "VOID" | "NONE"; past: boolean; signal: Signal | null; price: number | null;
  /** The candle still forming, for drawing after `bars` only: the box and the signal never read it. */
  forming: TfBar | null;
};
/** Candle sizes from an hour up, cut as the Potter page cuts them. */
const HOUR_TF: Record<number, Tf> = { 60: "1H", 120: "2H", 240: "4H" };
/**
 * The structure the chart shows when the engine has no setup: the newest consolidation that follows a
 * clear one-way move (it has an impulse, so empty space), by its last bounce, a box before a range on
 * the same candle. The engine's own pick is the last structure price is still within reach of, which
 * can be a wide old range long after newer boxes formed and broke. Null when there is none newer than
 * `pick` (a pick with no impulse in front of it always gives way).
 */
export function newestStructure(structures: readonly Structure[], pick: Structure | null): Structure | null {
  let best: Structure | null = null;
  for (const s of structures) {
    if (!s.impulse) continue;
    if (!best || s.lastContactI > best.lastContactI || (s.lastContactI === best.lastContactI && s.kind === "BOX" && best.kind !== "BOX")) best = s;
  }
  if (!best || best === pick) return null;
  return !pick || !pick.impulse || best.lastContactI > pick.lastContactI ? best : null;
}
/** Combined's Potter chart reads the engine with the Potter page's own rules, so both show the same boxes. */
const CHART_CFG: PotterConfig = POTTER_CONFIG;
/** Candles of `minutes` with their closing time, cut as the Potter engine cuts its own. */
export function potterBars(bars: readonly Bar[], minutes: number): TfBar[] {
  const sec = minutes * 60, out: TfBar[] = [];
  for (const b of bars) {
    const { min } = et(b.t), start = Math.floor(min / minutes) * minutes;
    const t = b.t - (b.t % 60) - (min - start) * 60, last = out[out.length - 1];
    if (last && last.t === t) { if (b.h > last.h) last.h = b.h; if (b.l < last.l) last.l = b.l; last.c = b.c; }
    else out.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, end: t + sec });
  }
  return out;
}
/**
 * Potter's chart: the engine's own box on candles of `minutes` (read from closed candles only, extended hours
 * included; the open candle comes back as `forming`, to draw), with the entry the 1H close confirms. `bars` are cleaned 5-minute bars; from an hour up
 * the candles are cut as the Potter page cuts them (`aggregate`), from `history` (hourly bars with the
 * live bars on the end).
 */
export function potterView(symbol: string, bars: readonly Bar[], minutes: number, nowSec: number, history: readonly Bar[] = bars): PotterView {
  const tf = HOUR_TF[minutes], src = tf ? history : bars;
  const all = tf ? aggregate([...src], tf) : potterBars(bars, minutes), closed = all.filter((b) => b.end <= nowSec), price = bars.at(-1)?.c ?? null;
  // The open candle moves with every price pull, whatever its size; the rules below still read closed candles only.
  const last = all.at(-1), forming = last && last.end > nowSec ? last : null;
  if (closed.length < 20 || price == null) return { bars: closed, from: 0, box: null, state: "NONE", past: false, signal: null, price, forming };
  // Under an hour the engine only names the candle size in its wording, which this page never shows.
  const label: Tf = tf ?? (minutes === 45 ? "45m" : minutes >= 30 ? "30m" : "15m");
  const an = analyzeTf(symbol, label, closed, price, CHART_CFG);
  // Boxes up to an hour are confirmed by the 15-minute close, read from the same 5-minute bars.
  const fine = { tf: CHART_CFG.fineConfirmTf, bars: aggregate([...bars], CHART_CFG.fineConfirmTf).filter((b) => b.end <= nowSec) };
  applyHourlyEntries(symbol, [an], aggregate([...src], "1H").filter((b) => b.end <= nowSec), price, CHART_CFG, fine);
  const h1 = aggregate([...src], "1H").filter((b) => b.end <= nowSec);
  // With no setup, the newest box after a clear move is the one to look at (while it is still on the chart), not an old range still in reach.
  const n = an.bars.length, found = an.signal ? null : newestStructure(an.structures, an.box);
  const newer = found && found.lastContactI >= n - TRIO.potterShow ? found : null;
  let box = newer ?? an.box, state: PotterView["state"] = newer ? newer.kind : an.state === "UNBOXABLE" ? "NONE" : an.state, past = !!newer, signal = an.signal;
  // The box is the most recent consolidation on this candle size: when the engine's bounce-counted pick
  // is older than the stretch that followed the newest clear move, that stretch is read instead, by the same rules.
  const latest = latestConsolidation(an.bars, CHART_CFG, label);
  if (latest && latest.endI >= n - TRIO.potterShow && (!box || box.lastContactI < latest.startI || (!box.impulse && latest.endI >= box.lastContactI))) {
    box = latest; signal = null; state = latest.kind; past = latest.phase !== "in";
    if (latest.kind === "BOX" && !latest.isVoid) {
      const re = analyzeTf(symbol, label, closed, price, CHART_CFG, { box: latest, structures: [...an.structures, latest].sort((x, y) => x.lastContactI - y.lastContactI || x.startI - y.startI) });
      applyHourlyEntries(symbol, [re], h1, price, CHART_CFG, fine);
      signal = re.signal; if (signal) past = false;
    }
  }
  const lead = box ? Math.min(box.impulse?.fromI ?? box.startI, box.startI) - TRIO.potterLead : n - 60;
  const from = Math.max(0, n - TRIO.potterShow, Math.min(lead, n - 40));
  return { bars: an.bars, from, box, state, past, signal, price, forming };
}

/**
 * Seconds until the candle now forming closes, on the New York clock (1, 2 and 4-hour candles close on
 * the hour, the even hours and every fourth hour, as the Potter page cuts them); null outside the hours the chart's candles trade in
 * (`ext`: Potter's extended hours, 04:00-20:00; otherwise the regular session) and on weekends.
 */
export function candleClosesIn(nowSec: number, minutes: number, ext = false): number | null {
  const e = et(nowSec), from = ext ? C.pmStart : C.open, to = ext ? 1200 : C.close;
  if (e.dow < 1 || e.dow > 5 || e.min < from || e.min >= to) return null;
  const sec = e.min * 60 + (Math.floor(nowSec) % 60), period = minutes * 60;
  const offset = !ext && minutes >= 30 ? C.open * 60 : 0;
  return Math.min(period - ((sec - offset) % period), (to - e.min) * 60 - (Math.floor(nowSec) % 60));
}

/** How far price has come toward breaking a range's high and its low, in bar segments; a broken side is full and marked. */
export type BreakMeter = { /** Filled segments toward the high / the low. */ up: number; down: number; upBroken: boolean; downBroken: boolean; /** Distance still to go to each side, in percent of price (0 once broken). */ upPct: number; downPct: number };
export const METER_SEGMENTS = 8;
/**
 * Display only: price's place between a range's low and high as two bars (they share the segments: 6 toward the
 * high leaves 2 toward the low). Price beyond a side fills that bar and empties the other. No signal of its own.
 */
export function breakMeter(price: number | null, high: number | null, low: number | null, segments = METER_SEGMENTS): BreakMeter | null {
  if (price == null || high == null || low == null || !(high > low)) return null;
  const upBroken = price > high, downBroken = price < low;
  const up = upBroken ? segments : downBroken ? 0 : Math.min(segments - 1, Math.max(1, Math.round(((price - low) / (high - low)) * segments)));
  return { up, down: segments - up, upBroken, downBroken, upPct: upBroken ? 0 : ((high - price) / price) * 100, downPct: downBroken ? 0 : ((price - low) / price) * 100 };
}
