// Early setups: a trend caught on its first broken level, before the core rules' full gate opens.
// Display reads only. The entries come from the same engine run a second time with `Settings.early`
// (the first broken level alone opens the gate); nothing here changes the core analysis or its signals.
import { ELLY_CONFIG as C } from "./config";
import { et, type Analysis, type Dir, type LevelName } from "./engine";
import type { DayRange, Gap } from "./gaps";
import { entryRead, type EntryRead } from "./live";

/** ENTER = the early pass fired and is still enterable; LATE = it fired and has moved on; READY = at its first
 *  pullback; TREND = first level broken, 8 EMA on its side, away from the pullback; TURN = a heads-up only:
 *  still in the middle, turned off the far side of the premarket range, closing across the 8 EMA. */
export type EarlyStage = "ENTER" | "LATE" | "READY" | "TREND" | "TURN";
export type EarlyRead = {
  dir: Dir; stage: EarlyStage;
  /** The level already broken and when its 10-minute candle closed; null for a heads-up. */
  broke: { name: LevelName; price: number; at: number } | null;
  /** The level still ahead: the second level of the full gate, or for a heads-up the level whose break starts the trend. */
  next: { name: LevelName; price: number } | null;
  /** The price to watch now (the pullback point, or for a heads-up the level to break) and how far away it is, percent. */
  watch: { name: string; at: number }; awayPct: number;
  entry: EntryRead | null;
};

const SIDE: Record<Dir, readonly [LevelName, LevelName]> = { LONG: ["PMH", "PDH"], SHORT: ["PML", "PDL"] };
const fired = (a: Analysis, d: Dir) => a.alerts.some((x) => x.kind === "TRIGGER" && x.dir === d);
const pctOf = (a: number, b: number) => (Math.abs(a - b) / a) * 100;

/** A heads-up from the core chart alone: price is still in the middle, the day's high (puts) or low (calls) tested the
 *  far side of the premarket range, and the last finished 10-minute candles all closed across the 8 EMA. Not a trade. */
export function turnRead(a: Analysis): EarlyRead | null {
  const { PMH, PML } = a.levels, price = a.price, ema = a.ema8;
  if (a.premarket || a.state === "DONE" || price == null || ema == null || PMH == null || PML == null || a.hod == null || a.lod == null) return null;
  if (a.updated != null && et(a.updated).min >= C.call.lastEntryMin) return null;
  if (!(price < PMH && price > PML)) return null;
  // The last candle of the list is still forming.
  const last = a.candles.slice(0, -1).slice(-C.early.closes);
  if (last.length < C.early.closes) return null;
  for (const s of [1, -1] as const) {
    const dir: Dir = s > 0 ? "LONG" : "SHORT";
    if (!last.every((c) => s * (c.c - c.e8) > 0) || s * (price - ema) <= 0 || fired(a, dir)) continue;
    const tested = s > 0 ? a.lod <= PML * (1 + C.early.testPct / 100) : a.hod >= PMH * (1 - C.early.testPct / 100);
    const name: LevelName = s > 0 ? "PMH" : "PML", at = s > 0 ? PMH : PML, awayPct = pctOf(price, at);
    if (!tested || awayPct > C.early.reachPct) continue;
    return { dir, stage: "TURN", broke: null, next: { name, price: at }, watch: { name, at }, awayPct, entry: null };
  }
  return null;
}

/** The early read of one ticker from its two analyses: `core` by the core rules, `early` by the early pass.
 *  Null once the core rules have the setup themselves (their lanes list it) or have already traded it that way. */
export function earlyRead(core: Analysis, early: Analysis): EarlyRead | null {
  if (core.premarket || early.premarket || core.state === "DONE" || core.state === "TRIGGERED" || early.price == null || early.ema8 == null) return null;
  const d = early.dir;
  if (!d || early.state === "CHOP" || early.state === "DONE") return turnRead(core);
  if (fired(core, d)) return null;
  const sign = d === "LONG" ? 1 : -1, price = early.price;
  const broke = early.broken && SIDE[d].includes(early.broken.name) ? early.broken : null;
  if (!broke) return null;
  const nextName = SIDE[d].find((n) => n !== broke.name)!, nextPrice = early.levels[nextName];
  const next = nextPrice != null && sign * (nextPrice - price) > 0 ? { name: nextName, price: nextPrice } : null;
  if (early.state === "TRIGGERED") {
    const entry = entryRead(early, false);
    return entry && { dir: d, stage: entry.late ? "LATE" : "ENTER", broke, next, watch: { name: "entry", at: entry.entry }, awayPct: pctOf(price, entry.entry), entry };
  }
  // From here it is a setup still to come: the core lanes own it once both levels are through.
  if (core.dir === d && core.state !== "CHOP") return null;
  if (early.updated != null && et(early.updated).min >= C.call.lastEntryMin) return null;
  // Only the first pullback of the day that way (a stop-out the other way does not count against it), and only
  // while the newest price still holds the broken level.
  if (fired(early, d) || sign * (price - broke.price) <= 0) return null;
  const level = Math.abs(price - broke.price) < Math.abs(price - early.ema8);
  const watch = level ? { name: broke.name as string, at: broke.price } : { name: "8 EMA", at: early.ema8 };
  return { dir: d, stage: early.state === "READY" ? "READY" : "TREND", broke, next, watch, awayPct: pctOf(price, watch.at), entry: null };
}

// ---- the scan's rough pick of early candidates, so the board follows them and their charts can confirm ----
export type EarlyScan = { symbol: string; dir: Dir; kind: "TREND" | "TURN"; awayPct: number; movePct: number };
/** Closes only, so the high/low test is looser here than on the chart; the chart has the last word. */
const SCAN_TEST_PCT = 0.3;
export function earlyScan(g: Gap, now: number, exact?: DayRange | null): EarlyScan | null {
  const hi = exact ? exact.pdh : g.yHi, lo = exact ? exact.pdl : g.yLo;
  if (hi == null || lo == null || g.pmHi == null || g.pmLo == null) return null;
  const k = 2 / (C.emaFast + 1), session: { c: number; e: number }[] = [];
  let ema: number | null = null, count = 0, slot: number | null = null, close = 0, dayHi = -Infinity, dayLo = Infinity, first: number | null = null;
  const commit = () => {
    if (slot == null || g.open + (slot + 1) * 600 > now) return;
    ema = ema == null ? close : ema + k * (close - ema);
    count++;
    if (slot >= 0) session.push({ c: close, e: ema });
  };
  for (let i = 0; i < g.line.length; i++) {
    const s = Math.floor((g.lt[i]! - g.open) / 600), v = g.line[i]!;
    if (s !== slot) { commit(); slot = s; }
    close = v;
    if (g.lt[i]! >= g.open) { first ??= v; dayHi = Math.max(dayHi, v); dayLo = Math.min(dayLo, v); }
  }
  commit();
  const last = session.at(-1), p = g.price;
  if (!last || first == null || count < C.live.minCandles) return null;
  for (const s of [1, -1] as const) {
    const dir: Dir = s > 0 ? "LONG" : "SHORT", pm = s > 0 ? g.pmHi : g.pmLo, pd = s > 0 ? hi : lo;
    const movePct = (s * (p - first) / first) * 100;
    if (s * (last.c - last.e) <= 0 || s * (p - last.e) <= 0) continue;
    if (s * (last.c - pm) > 0 && s * (p - pm) > 0) {
      // Through yesterday's level too is the full gate: the live list has it.
      if (s * (last.c - pd) > 0) return null;
      return movePct >= C.early.minMovePct ? { symbol: g.symbol, dir, kind: "TREND", awayPct: pctOf(p, last.e), movePct } : null;
    }
    const recent = session.slice(-C.early.closes);
    if (recent.length < C.early.closes || !recent.every((x) => s * (x.c - x.e) > 0) || !(p < g.pmHi && p > g.pmLo)) continue;
    const tested = s > 0 ? dayLo <= g.pmLo * (1 + SCAN_TEST_PCT / 100) : dayHi >= g.pmHi * (1 - SCAN_TEST_PCT / 100);
    const awayPct = pctOf(p, pm);
    if (tested && awayPct <= C.early.reachPct) return { symbol: g.symbol, dir, kind: "TURN", awayPct, movePct };
  }
  return null;
}

/** The early candidates the board should follow: first-level trends by the size of their move (two thirds of the places),
 *  then heads-ups nearest their break; places one kind leaves empty go to the other. */
export function earlyBoard(gaps: readonly Gap[], now: number, exact: Record<string, DayRange | undefined> = {}, count: number = C.early.board): string[] {
  const all = gaps.flatMap((g) => { const e = earlyScan(g, now, exact[g.symbol]); return e ? [e] : []; });
  const trend = all.filter((e) => e.kind === "TREND").sort((a, b) => b.movePct - a.movePct || a.symbol.localeCompare(b.symbol));
  const turn = all.filter((e) => e.kind === "TURN").sort((a, b) => a.awayPct - b.awayPct || a.symbol.localeCompare(b.symbol));
  const share = Math.ceil((count * 2) / 3);
  return [...trend.slice(0, share), ...turn.slice(0, count - Math.min(share, trend.length)), ...trend.slice(share)].slice(0, count).map((e) => e.symbol);
}
