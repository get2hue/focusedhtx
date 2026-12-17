import { ELLY_CONFIG } from "./config";
import type { DayRange, Gap, Pick } from "./gaps";

// ---- live setups across the whole list ----
// The sheet's three gates, read from each stock's latest finished 10-minute close in the scan feed:
// out of the middle (beyond the premarket range), outside day (beyond yesterday's range) and the
// 8 EMA agreeing. All three = GO (wait for the pullback, never the break itself); two = WATCH.
// This is a list to pick charts from: the entry itself is called by the engine once a chart is open.
export type Live = {
  symbol: string; name: string; dir: "LONG" | "SHORT"; tier: "GO" | "WATCH";
  price: number;
  /** Today's move from yesterday's close and the fixed premarket gap, percent. */
  changePct: number; gapPct: number;
  /** Yesterday's and the premarket level on the trade's side, and the 8 EMA of 10-minute closes. */
  pd: number; pm: number; ema8: number;
  outOfMiddle: boolean; outsideDay: boolean; emaAgrees: boolean;
  /** Percent the price sits beyond the 8 EMA on the trade's side; negative on the wrong side of it. */
  fromEmaPct: number;
  /** GO only: the price is back at the 8 EMA (the pullback), not floating away from it. */
  atEma: boolean;
  /** The pullback this stock offers now: L = retest of the broken level, E = tap of the 8 EMA; with the price to watch. */
  setup: "L" | "E"; trigger: number; triggerName: "PDH" | "PDL" | "PMH" | "PML" | "8 EMA";
  /** Percent the newest price sits past that trigger on the trade's side. */
  fromPct: number;
  /** FRESH = at the trigger now (the pullback); WAIT = extended, let it come back; BACK = the newest price gave a gate back. */
  status: "FRESH" | "WAIT" | "BACK";
  /** Why a stock is not GO, in a few words; empty for GO. */
  miss: string;
  /** How many of the three gates pass on the newest price. */
  gates: number;
  /** Rough guides from 5-minute closes (the chart has the exact ones): the last finished 10-minute candle's far side, and the day's high or low. */
  stop: number | null; target: number | null;
};

export function liveOf(g: Gap, now: number, exact?: DayRange | null): Live | null {
  const hi = exact ? exact.pdh : g.yHi, lo = exact ? exact.pdl : g.yLo;
  if (hi == null || lo == null || g.pmHi == null || g.pmLo == null) return null;
  // Finished 10-minute closes since the start of premarket; the 8 EMA runs over all of them.
  const k = 2 / (ELLY_CONFIG.emaFast + 1);
  let ema: number | null = null, count = 0, last: number | null = null, slot: number | null = null, close = 0;
  let cLo = Infinity, cHi = -Infinity, lastLo: number | null = null, lastHi: number | null = null, dayHi = -Infinity, dayLo = Infinity;
  const commit = () => {
    if (slot == null || g.open + (slot + 1) * 600 > now) return;
    ema = ema == null ? close : ema + k * (close - ema);
    count++;
    last = slot >= 0 ? close : null;
    lastLo = slot >= 0 ? cLo : null; lastHi = slot >= 0 ? cHi : null;
  };
  for (let i = 0; i < g.line.length; i++) {
    const s = Math.floor((g.lt[i]! - g.open) / 600), v = g.line[i]!;
    // A candle opens where the one before it closed, so that price is part of its range.
    if (s !== slot) { commit(); slot = s; cLo = cHi = i > 0 ? g.line[i - 1]! : v; }
    close = v;
    cLo = Math.min(cLo, v); cHi = Math.max(cHi, v);
    if (g.lt[i]! >= g.open) { dayHi = Math.max(dayHi, v); dayLo = Math.min(dayLo, v); }
  }
  commit();
  const c: number | null = last, e: number | null = ema;
  if (c == null || e == null || count < ELLY_CONFIG.live.minCandles) return null;
  const up = c > hi, down = c < lo, above = c > g.pmHi, below = c < g.pmLo;
  const dir = up ? "LONG" : down ? "SHORT" : above ? "LONG" : below ? "SHORT" : null;
  if (!dir) return null;
  const long = dir === "LONG";
  const outsideDay = long ? up : down, outOfMiddle = long ? above : below, emaAgrees = long ? c > e : c < e;
  const passed = Number(outsideDay) + Number(outOfMiddle) + Number(emaAgrees);
  if (passed < 2) return null;
  const p = g.price, tol = ELLY_CONFIG.readyPct * 100, sign = long ? 1 : -1;
  const pd = long ? hi : lo, pm = long ? g.pmHi : g.pmLo;
  const fromEmaPct = ((long ? p - e : e - p) / e) * 100;
  // The level a retest comes back to is the last one broken: the one nearest the price.
  const level = long ? Math.max(pd, pm) : Math.min(pd, pm);
  const levelName = level === pd ? (long ? "PDH" : "PDL") : long ? "PMH" : "PML";
  const fromLevelPct = (sign * (p - level) / level) * 100;
  const atLevel = Math.abs(fromLevelPct) <= tol, atEma = Math.abs(fromEmaPct) <= tol;
  // The newest price can give a gate back before the 10-minute candle closes: that is no longer a GO.
  const inMiddle = sign * (p - pm) < 0 && Math.abs((p - pm) / pm) * 100 > tol;
  const backInside = sign * (p - pd) < 0 && Math.abs((p - pd) / pd) * 100 > tol;
  const lostEma = fromEmaPct < 0 && !atEma && !atLevel;
  const passed3 = passed === 3;
  // A stop the price is already through is no stop: the chart gives the real one.
  const rawStop: number | null = long ? lastLo : lastHi;
  const back = passed3 && (inMiddle || backInside || lostEma);
  const miss = !outsideDay ? "Inside day · chop" : !outOfMiddle ? "In the middle" : !emaAgrees ? "8 EMA against"
    : inMiddle ? "Back in the middle" : backInside ? `Back ${long ? "under" : "over"} ${long ? "PDH" : "PDL"}` : lostEma ? `Lost the 8 EMA — no ${long ? "calls" : "puts"}` : "";
  const tier = passed3 && !back ? "GO" : "WATCH";
  // The pullback on offer: the level retest when the price is at the level, otherwise the 8 EMA tap
  // (whichever of the two the price would reach first when it is extended).
  const useLevel = atLevel || (!atEma && sign * (level - e) > 0 && fromLevelPct > 0);
  return {
    symbol: g.symbol, name: g.name, dir, tier, price: p, changePct: ((p - g.prev) / g.prev) * 100, gapPct: g.gapPct,
    pd, pm, ema8: e, outOfMiddle, outsideDay, emaAgrees, fromEmaPct,
    atEma: tier === "GO" && atEma,
    setup: useLevel ? "L" : "E", trigger: useLevel ? level : e, triggerName: useLevel ? levelName : "8 EMA",
    fromPct: useLevel ? fromLevelPct : fromEmaPct,
    status: tier !== "GO" ? "BACK" : atLevel || atEma ? "FRESH" : "WAIT",
    miss, gates: passed - (back ? 1 : 0),
    stop: rawStop != null && sign * (p - rawStop) > 0 ? rawStop : null, target: Number.isFinite(dayHi) ? (long ? dayHi : dayLo) : null,
  };
}

/** GO first (the pullbacks on offer now, then the closest to one), then WATCH with the biggest movers first. */
export function rankLive(gaps: Gap[], now: number, exact: Record<string, DayRange | undefined> = {}): Live[] {
  return gaps
    .flatMap((g) => { const l = liveOf(g, now, exact[g.symbol]); return l ? [l] : []; })
    .sort((a, b) => (a.tier !== b.tier ? (a.tier === "GO" ? -1 : 1)
      : a.tier === "GO" ? Number(b.status === "FRESH") - Number(a.status === "FRESH") || Math.abs(a.fromPct) - Math.abs(b.fromPct) || a.symbol.localeCompare(b.symbol)
      : Math.abs(b.changePct) - Math.abs(a.changePct) || a.symbol.localeCompare(b.symbol)));
}

// ---- which stocks the board follows by itself ----
// Entries are only called for stocks on the board, so it must hold the stocks that are really moving.
// Before the bell that is the best morning picks. Once the session is open it is every stock beyond both
// its premarket range and yesterday's range, the biggest move of the day first: those two gates hold
// still while the 8 EMA gate flips minute to minute, so a trending stock stays put through its pullbacks.
// Morning picks fill whatever room is left.
export function boardOf(trade: readonly Pick[], live: readonly Live[], count: number): string[] {
  const moving = live.filter((l) => l.outsideDay && l.outOfMiddle)
    .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct) || a.symbol.localeCompare(b.symbol));
  return [...new Set([...moving.map((l) => l.symbol), ...trade.map((p) => p.symbol)])].slice(0, count);
}

// ---- the market read at the top of the page ----
// SPY and QQQ against their own premarket range: both inside = the middle = chop. It is a read of the
// day only; it never blocks or changes a signal.
export type IndexRead = { symbol: string; price: number | null; pmh: number | null; pml: number | null; pdh: number | null; pdl: number | null };
export type Market = { tone: "CHOP" | "UP" | "DOWN" | "MIXED"; title: string; why: string; how: string };

export function marketRead(rows: IndexRead[]): Market | null {
  const seen: { symbol: string; price: number; side: "above" | "below" | "middle"; outside: boolean }[] = [];
  for (const r of rows) {
    if (r.price == null || r.pmh == null || r.pml == null) return null;
    const side = r.price > r.pmh ? "above" : r.price < r.pml ? "below" : "middle";
    seen.push({ symbol: r.symbol, price: r.price, side, outside: side === "above" ? r.pdh != null && r.price > r.pdh : side === "below" ? r.pdl != null && r.price < r.pdl : false });
  }
  if (!seen.length) return null;
  const names = seen.map((s) => `${s.symbol} ${s.price.toFixed(2)}`).join(" and "), both = seen.length > 1 ? "are both" : "is";
  const all = (side: string) => seen.every((s) => s.side === side), outside = seen.every((s) => s.outside);
  if (all("middle")) return { tone: "CHOP", title: "Chop", why: `${names} ${both} inside the premarket high/low range.`, how: "The middle is no trade. Wait for a break of the premarket range, then the pullback." };
  if (all("above")) return { tone: "UP", title: "Trend up", why: `${names} ${both} above the premarket high${outside ? " and yesterday's high" : ", still inside yesterday's range"}.`, how: "Calls only on stocks that pass all three gates. Enter on the pullback to the level or the 8 EMA, never the break." };
  if (all("below")) return { tone: "DOWN", title: "Trend down", why: `${names} ${both} below the premarket low${outside ? " and yesterday's low" : ", still inside yesterday's range"}.`, how: "Puts only on stocks that pass all three gates. Enter on the pullback to the level or the 8 EMA, never the break." };
  const word = { above: "above its premarket high", below: "below its premarket low", middle: "in the middle" };
  return { tone: "MIXED", title: "Mixed", why: `${seen.map((s) => `${s.symbol} ${s.price.toFixed(2)} is ${word[s.side]}`).join(", ")}.`, how: "Be picky: only stocks out of their own middle with the 8 EMA agreeing." };
}

// ---- ripe now: every stock that meets the sheet, premarket gappers first ----
// The top of the page. After the open: every stock that passes all three gates on the newest price (a live GO).
// Before the open: every stock whose premarket price is already beyond yesterday's high or low (a TRADE pick).
// Stocks that gapped at least `minGap` percent the way they trade (`gapper`) lead; within each group the ones
// at the pullback now come first, then the biggest gap. A gapper still beyond both levels whose last 10-minute close dipped just across the 8 EMA
// (within `ripe.tapPct`) is listed as TAP: that is the E-entry pullback in progress, not a broken trend, so
// it waits for the higher low (calls) or rejection wick (puts). A list to open charts from; the entry itself is still called by the engine on the chart.
export type Ripe = {
  symbol: string; name: string; dir: "LONG" | "SHORT"; gapPct: number; price: number; changePct: number;
  /** FRESH = at the level or 8 EMA now; TAP = dipped just across the 8 EMA, still beyond both levels; WAIT = all gates pass but extended; PRE = before the open. */
  status: "FRESH" | "TAP" | "WAIT" | "PRE";
  /** Gapped at least the minimum the way it trades: these lead the list. */
  gapper: boolean;
  live: Live | null; pick: Pick | null;
};
const RIPE_ORDER = { FRESH: 0, TAP: 1, WAIT: 2, PRE: 3 } as const;

/** FRESH / TAP / WAIT for a live row, or null when it is not ripe. */
function ripeStatus(l: Live): "FRESH" | "TAP" | "WAIT" | null {
  if (l.tier === "GO") return l.status === "FRESH" ? "FRESH" : "WAIT";
  const sign = l.dir === "LONG" ? 1 : -1;
  const holds = sign * (l.price - l.pd) > 0 && sign * (l.price - l.pm) > 0;
  return l.outsideDay && l.outOfMiddle && !l.emaAgrees && holds && l.fromEmaPct >= -ELLY_CONFIG.ripe.tapPct ? "TAP" : null;
}

export function rankRipe(picks: readonly Pick[], live: readonly Live[], minGap: number, sessionOpen: boolean): Ripe[] {
  const gapped = (dir: "LONG" | "SHORT", gap: number) => (dir === "LONG" ? gap >= minGap : gap <= -minGap);
  const bySym = new Map(picks.map((p) => [p.symbol, p]));
  const out: Ripe[] = sessionOpen
    ? live.flatMap((l) => {
        const status = ripeStatus(l);
        return status ? [{ symbol: l.symbol, name: l.name, dir: l.dir, gapPct: l.gapPct, price: l.price, changePct: l.changePct, status, gapper: gapped(l.dir, l.gapPct), live: l, pick: bySym.get(l.symbol) ?? null }] : [];
      })
    : picks.filter((p) => p.tier === "TRADE").map((p) => ({
        symbol: p.symbol, name: p.name, dir: p.dir, gapPct: p.gapPct, price: p.gap.price, changePct: ((p.gap.price - p.gap.prev) / p.gap.prev) * 100,
        status: "PRE", gapper: gapped(p.dir, p.gapPct), live: null, pick: p,
      }));
  // Gappers by the size of the gap; the rest by the size of the day's move.
  const size = (r: Ripe) => Math.abs(r.gapper ? r.gapPct : r.changePct);
  return out.sort((a, b) => Number(b.gapper) - Number(a.gapper) || RIPE_ORDER[a.status] - RIPE_ORDER[b.status] || size(b) - size(a) || a.symbol.localeCompare(b.symbol));
}

// ---- what to trade today: every ripe stock still moving its way, the most lined-up first ----
// A stock qualifies when it is ripe and still going its way: a gapper must be running beyond its gap, a
// stock that did not gap must be up (calls) or down (puts) on the day. Before the open: every TRADE pick
// that gapped or holds its side of the premarket range. The market read never vetoes a direction.
// Three ways on (`bestPath`): the score floor, a clean pullback, or a strong runner waiting for its pullback.
// `strengthOf` counts how many of the sheet's own conditions line up; it orders the list and is shown as
// "n of m lined up" — a count, never a win rate.
export type Strength = { score: number; of: number; checks: { label: string; ok: boolean }[] };
export function strengthOf(r: Ripe, tone: Market["tone"] | null): Strength {
  const sign = r.dir === "LONG" ? 1 : -1, l = r.live;
  const withMarket = { label: "Market agrees", ok: tone === (r.dir === "LONG" ? "UP" : "DOWN") };
  const gapped = { label: `Gapped ${ELLY_CONFIG.gapMinPct}%+`, ok: r.gapper };
  const checks = r.status === "PRE"
    ? [gapped, { label: "Holding its premarket side", ok: (r.pick?.hold ?? 0) >= ELLY_CONFIG.pick.holdMin }]
    : [
        { label: "At the pullback", ok: r.status === "FRESH" || r.status === "TAP" },
        { label: "Near the 8 EMA", ok: l != null && Math.abs(l.fromEmaPct) <= ELLY_CONFIG.best.nearEmaPct },
        gapped,
        { label: "Extending past the gap", ok: sign * (r.changePct - r.gapPct) > 0 },
        withMarket,
      ];
  return { score: checks.filter((c) => c.ok).length, of: checks.length, checks };
}

/** How a ripe stock gets onto "What to trade today": by its score, as a clean pullback, or not at all. */
export type BestPath = "SCORE" | "PULLBACK" | "RUNNER" | null;
function bestPath(r: Ripe, score: number): BestPath {
  const sign = r.dir === "LONG" ? 1 : -1, { minScore, minScorePre, nearEmaPct, runnerMinPct } = ELLY_CONFIG.best;
  const moving = r.status === "PRE"
    ? r.gapper || (r.pick?.hold ?? 0) >= ELLY_CONFIG.pick.holdMin
    : r.gapper ? sign * (r.changePct - r.gapPct) > 0 : sign * r.changePct > 0;
  if (!moving) return null;
  if (score >= (r.status === "PRE" ? minScorePre : minScore)) return "SCORE";
  // Keep the four-condition floor, but do not require a gap or index agreement for a clean
  // pullback: both price gates, the EMA tap and continued movement matter more than those bonuses.
  if (r.status !== "PRE" && (r.status === "FRESH" || r.status === "TAP")
    && r.live != null && r.live.outsideDay && r.live.outOfMiddle
    && Math.abs(r.live.fromEmaPct) <= nearEmaPct
    && sign * (r.changePct - r.gapPct) > 0) return "PULLBACK";
  // The day's strong trenders: every gate passes but the price is away from its pullback, so the two
  // pullback conditions cannot line up. A big enough move its way keeps it listed as "wait for the pullback".
  return r.status === "WAIT" && r.live?.tier === "GO"
    && sign * r.changePct >= runnerMinPct && sign * (r.changePct - r.gapPct) > 0 ? "RUNNER" : null;
}

/** Strongest first: setups at their pullback before extended ones, then the count of lined-up conditions, then the move their way. */
function byStrength(ripe: readonly Ripe[], tone: Market["tone"] | null): Ripe[] {
  const sign = (r: Ripe) => (r.dir === "LONG" ? 1 : -1);
  const score = new Map(ripe.map((r) => [r, strengthOf(r, tone).score]));
  return [...ripe].sort((a, b) => Number(a.status === "WAIT") - Number(b.status === "WAIT")
      || (score.get(b) ?? 0) - (score.get(a) ?? 0)
      || RIPE_ORDER[a.status] - RIPE_ORDER[b.status]
      || (a.status === "PRE" ? (b.pick?.score ?? 0) - (a.pick?.score ?? 0) : sign(b) * b.changePct - sign(a) * a.changePct)
      || a.symbol.localeCompare(b.symbol));
}

export function bestOf(ripe: readonly Ripe[], tone: Market["tone"] | null, max: number = ELLY_CONFIG.best.max): Ripe[] {
  // The user's cap: only the strongest `max` are listed, however many qualify.
  return byStrength(ripe.filter((r) => bestPath(r, strengthOf(r, tone).score) != null), tone).slice(0, max);
}

/**
 * The chart-side watchlist: every ripe stock (not only the shortlist's), none dropped. Those that make
 * "What to trade today" lead, in its order; the other ripe stocks follow, strongest first. Display order only.
 */
export function rankWatch(ripe: readonly Ripe[], tone: Market["tone"] | null): Ripe[] {
  const best = bestOf(ripe, tone, Infinity), on = new Set(best);
  return [...best, ...byStrength(ripe.filter((r) => !on.has(r)), tone)];
}

/** Keep qualifying incumbents in place using their newest data; ranked newcomers fill vacancies only. */
export function steadyBest(previous: readonly string[], ranked: readonly Ripe[], max: number = ELLY_CONFIG.best.max): Ripe[] {
  const key = (r: Ripe) => `${r.symbol}:${r.dir}`;
  const latest = new Map(ranked.map((r) => [key(r), r]));
  const kept = previous.flatMap((id) => { const r = latest.get(id); return r ? [r] : []; });
  const used = new Set(kept.map(key));
  const out = [...kept, ...ranked.filter((r) => !used.has(key(r)))].slice(0, max);
  // Readiness may change, but score and price fluctuations never shuffle a still-valid row.
  return out.sort((a, b) => Number(a.status === "WAIT") - Number(b.status === "WAIT"));
}

// ---- setup types: the list grouped by the pullback on offer ----
// Display only: the same matches, named by what the sheet says to do with them now.
export const SETUP_TYPES = [
  ["LEVEL", "Level retest", "L entry: back at the broken level"],
  ["EMA", "8 EMA tap", "E entry: back at the 8 EMA"],
  ["EXTENDED", "Extended", "Passes every gate; wait for the pullback"],
  ["PRE", "Premarket", "Before the open: wait for the break and pullback"],
] as const;
export type SetupType = (typeof SETUP_TYPES)[number][0];
export function setupTypeOf(r: Ripe): SetupType {
  if (r.status === "PRE") return "PRE";
  if (r.status === "WAIT") return "EXTENDED";
  return r.status === "FRESH" && r.live?.setup === "L" ? "LEVEL" : "EMA";
}
export type SetupGroup = { type: SetupType; label: string; hint: string; rows: Ripe[] };
/** Groups in the fixed order above, empty ones left out; each keeps the order it was given, so the first row of a strength-ordered list is the group's strongest. */
export function groupBest(rows: readonly Ripe[]): SetupGroup[] {
  return SETUP_TYPES.flatMap(([type, label, hint]) => {
    const mine = rows.filter((r) => setupTypeOf(r) === type);
    return mine.length ? [{ type, label, hint, rows: mine }] : [];
  });
}

// ---- why a ticker is on the list: each filter it was run through, with its numbers ----
export type Why = { type: SetupType; path: BestPath; reason: string; gates: { label: string; ok: boolean; detail: string }[]; strength: Strength };
export function whyOf(r: Ripe, tone: Market["tone"] | null): Why {
  const long = r.dir === "LONG", sign = long ? 1 : -1, l = r.live, p = r.pick;
  const strength = strengthOf(r, tone), path = bestPath(r, strength.score);
  const $ = (v: number) => `$${v.toFixed(2)}`, pc = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}%`;
  const side = long ? "above" : "below", hl = long ? "high" : "low";
  const gates: Why["gates"] = [];
  if (l) {
    const holds = (level: number) => sign * (r.price - level) > 0;
    gates.push(
      { label: "Outside day", ok: l.outsideDay && holds(l.pd), detail: `${$(r.price)} is ${holds(l.pd) ? side : "back inside"} yesterday's ${hl} ${$(l.pd)}` },
      { label: "Out of the middle", ok: l.outOfMiddle && holds(l.pm), detail: `${$(r.price)} is ${holds(l.pm) ? side : "back inside"} the premarket ${hl} ${$(l.pm)}` },
      { label: "8 EMA agrees", ok: l.emaAgrees, detail: l.emaAgrees ? `Last 10-minute close ${side} the 8 EMA ${$(l.ema8)}` : `Tapping the 8 EMA ${$(l.ema8)}: ${Math.abs(l.fromEmaPct).toFixed(2)}% across, inside the ${ELLY_CONFIG.ripe.tapPct}% allowed` },
      r.gapper
        ? { label: "Still running past its gap", ok: sign * (r.changePct - r.gapPct) > 0, detail: `Day ${pc(r.changePct)} against a ${pc(r.gapPct)} gap` }
        : { label: `Still ${long ? "up" : "down"} on the day`, ok: sign * r.changePct > 0, detail: `Day ${pc(r.changePct)}` },
    );
  } else if (p) {
    gates.push(
      { label: "Premarket beyond yesterday's range", ok: p.tier === "TRADE", detail: `${$(p.price)} is ${Math.abs(p.thruPct).toFixed(2)}% ${p.thruPct >= 0 ? "beyond" : "inside"} yesterday's ${hl} ${$(p.level)}` },
      { label: "Gapped or holding its side", ok: r.gapper || p.hold >= ELLY_CONFIG.pick.holdMin, detail: `Gap ${pc(r.gapPct)} · sitting ${Math.round(p.hold * 100)}% of the way to its premarket ${hl}` },
    );
  }
  const floor = r.status === "PRE" ? ELLY_CONFIG.best.minScorePre : ELLY_CONFIG.best.minScore;
  const reason = path === "SCORE" ? `${strength.score} of ${strength.of} conditions line up (the list needs ${floor}).`
    : path === "PULLBACK" ? `Clean pullback: beyond both levels, within ${ELLY_CONFIG.best.nearEmaPct}% of the 8 EMA and still extending, so it is listed with ${strength.score} of ${strength.of} — no gap or market agreement needed.`
    : path === "RUNNER" ? `Strong runner: passes every gate and is ${pc(r.changePct)} on the day (the list needs ${ELLY_CONFIG.best.runnerMinPct}%), but it is away from its pullback — no entry until it comes back to the level or the 8 EMA.`
    : `Not on the list: ${strength.score} of ${strength.of} conditions line up (needs ${floor}) and it is not a clean pullback.`;
  return { type: setupTypeOf(r), path, reason, gates, strength };
}

// ---- confirmed by the chart: the list never says more than the engine does ----
// The list above is read from 5-minute closes in the scan feed; the chart's engine replays real candles and
// is stricter (a level must be traded back to and closed through, two stop-outs end a ticker's day, a lost
// 8 EMA is no trade). A stock is listed only while the engine agrees on its side, worded by the engine's state.
export type EngineRead = { state: "CHOP" | "WATCH" | "READY" | "TRIGGERED" | "DONE"; dir: "LONG" | "SHORT" | null; premarket: boolean; stopOuts?: number };
/** The row as the chart confirms it, null when the chart says no trade, "PENDING" while its candles are not in hand. Premarket picks have nothing to confirm yet. */
export function confirmRipe(r: Ripe, a: EngineRead | undefined): Ripe | null | "PENDING" {
  if (r.status === "PRE") return r;
  if (!a || a.premarket) return "PENDING";
  if (a.dir !== r.dir || a.state === "CHOP" || a.state === "DONE") return null;
  if (a.state !== "TRIGGERED") {
    // A setup that already stopped out has failed: it is listed again only when the chart fires a new entry.
    if ((a.stopOuts ?? 0) > 0) return null;
    // The newest price must still sit beyond both levels; back inside either one is no setup.
    const sign = r.dir === "LONG" ? 1 : -1;
    if (r.live && (sign * (r.price - r.live.pd) <= 0 || sign * (r.price - r.live.pm) <= 0)) return null;
  }
  // The engine's "wait for the pullback" is not at the pullback, and its "watch for the tap" / open trade is.
  if (a.state === "WATCH") return r.status === "WAIT" ? r : { ...r, status: "WAIT" };
  return r.status === "WAIT" ? { ...r, status: "FRESH" } : r;
}

// ---- is the entry still enterable: the chart's open trade, read against the clock and the price ----
// Display only: the engine's entry is unchanged. An open trade is "Enter now" only while it is young and the
// price still sits near the entry; once it has run toward Target 1, reached it, or aged out, it is too late to chase.
/** Minutes after midnight in New York. */
const minuteET = (t: number) => { const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t * 1000)); return Number(p.find((x) => x.type === "hour")?.value) * 60 + Number(p.find((x) => x.type === "minute")?.value); };
export type OpenTrade = {
  state: string; price: number | null; updated: number | null;
  plan: { dir: "LONG" | "SHORT"; entry: number; stop: number; t1: number } | null;
  alerts: readonly { kind: string; t: number; dir?: string | null }[];
  levels?: { PMH: number | null; PML: number | null; PDH: number | null; PDL: number | null };
};
export type EntryRead = {
  dir: "LONG" | "SHORT"; at: number; entry: number; stop: number; t1: number;
  /** Minutes from the entry to the newest price bar. */
  ageMin: number;
  /** Percent of the way from entry to Target 1 the price has covered; negative = a better price than the entry. */
  ranPct: number;
  /** Why it is too late, or null while it can still be entered. */
  late: "T1" | "STOP" | "BACK" | "AGAIN" | "EOD" | "RAN" | "OLD" | null;
  /** Which entry of the day this is that way: 1 = the first, 2 = a re-entry. */
  nth: number;
};
/** `holds` = also require the newest price beyond both levels (the core rules); the early pass trades before the second level goes. */
export function entryRead(a: OpenTrade, holds = true): EntryRead | null {
  if (a.state !== "TRIGGERED" || !a.plan || a.price == null) return null;
  const trigger = a.alerts.filter((x) => x.kind === "TRIGGER").at(-1);
  if (!trigger) return null;
  const { dir, entry, stop, t1 } = a.plan, sign = dir === "LONG" ? 1 : -1, reach = Math.abs(t1 - entry);
  const ageMin = Math.max(0, ((a.updated ?? trigger.t) - trigger.t) / 60);
  const ranPct = reach > 0 ? (sign * (a.price - entry) / reach) * 100 : 0;
  const { freshMin, chasePct } = ELLY_CONFIG.call, nth = a.alerts.filter((x) => x.kind === "TRIGGER" && x.dir === dir).length;
  // Back behind yesterday's level or the premarket level on the newest price: the break is not holding.
  const lv = a.levels, behind = lv && holds ? (dir === "LONG" ? [lv.PDH, lv.PMH] : [lv.PDL, lv.PML]).some((L) => L != null && sign * (a.price! - L) <= 0) : false;
  const late = a.alerts.some((x) => x.kind === "TARGET1" && x.t >= trigger.t) ? "T1" : sign * (a.price - stop) <= 0 ? "STOP" : behind ? "BACK"
    // The move was already traded twice today: a further entry the same way is not the setup any more.
    : nth > ELLY_CONFIG.call.maxEntries ? "AGAIN"
    : minuteET(trigger.t) >= ELLY_CONFIG.call.lastEntryMin ? "EOD" : ranPct > chasePct ? "RAN" : ageMin > freshMin ? "OLD" : null;
  return { dir, at: trigger.t, entry, stop, t1, ageMin, ranPct, late, nth };
}

// ---- get ready: the chart's own READY state, re-checked on the newest price ----
// Nothing here comes from the scan's 5-minute closes: the engine replays the 10-minute candles and calls READY
// only after a full level break with price pulling back to the level or the 8 EMA. Listed only while the
// newest price still holds beyond yesterday's range and the premarket range and the ticker has not stopped out.
export type ReadyChart = {
  state: string; dir: "LONG" | "SHORT" | null; price: number | null; premarket: boolean; stopOuts: number; ema8: number | null;
  levels: { PMH: number | null; PML: number | null; PDH: number | null; PDL: number | null };
  broken: { name: string; price: number } | null; hod: number | null; lod: number | null;
  updated: number | null; alerts: readonly { kind: string; dir?: string | null }[];
};
export type ReadyRead = {
  dir: "LONG" | "SHORT";
  /** The pullback to watch: the broken level or the 8 EMA, whichever the price is nearer. */
  watch: "LEVEL" | "EMA"; name: string; at: number;
  /** Target 1 by the sheet: the new high (calls) or low (puts) of the day. */
  t1: number | null;
  /** Percent between the price and the pullback point. */
  awayPct: number;
};
/** `closed`: the session is over and the read is a record of how the day ended, so the last-entry time does not empty it. */
export function readyRead(a: ReadyChart, closed = false): ReadyRead | null {
  if (a.premarket || a.state !== "READY" || !a.dir || a.price == null || a.ema8 == null || a.stopOuts > 0) return null;
  // Only while the day's entries that way are not used up.
  if (a.alerts.filter((x) => x.kind === "TRIGGER" && x.dir === a.dir).length >= ELLY_CONFIG.call.maxEntries) return null;
  if (!closed && a.updated != null && minuteET(a.updated) >= ELLY_CONFIG.call.lastEntryMin) return null;
  const long = a.dir === "LONG", sign = long ? 1 : -1;
  const pd = long ? a.levels.PDH : a.levels.PDL, pm = long ? a.levels.PMH : a.levels.PML;
  if (pd == null || pm == null || sign * (a.price - pd) <= 0 || sign * (a.price - pm) <= 0) return null;
  const level = a.broken && Math.abs(a.price - a.broken.price) < Math.abs(a.price - a.ema8) ? a.broken : null;
  const at = level ? level.price : a.ema8;
  // Target 1 is the day's high or low: with the price already on it there is nothing to trade toward.
  const t1 = long ? a.hod : a.lod;
  if (!closed && t1 != null && (sign * (t1 - a.price) / a.price) * 100 < ELLY_CONFIG.call.minRoomPct) return null;
  return { dir: a.dir, watch: level ? "LEVEL" : "EMA", name: level ? level.name : "8 EMA", at, t1: long ? a.hod : a.lod, awayPct: (Math.abs(a.price - at) / a.price) * 100 };
}
