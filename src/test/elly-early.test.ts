import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, EARLY_SETTINGS, ELLY_CONFIG } from "@/lib/elly/config";
import { analyze, type Alert, type Analysis, type EBar } from "@/lib/elly/engine";
import { earlyBoard, earlyRead, earlyScan, turnRead } from "@/lib/elly/early";
import { gapOf, type GapFeed } from "@/lib/elly/gaps";

// Wed 14 Jan 2026 (New York is UTC-5). Premarket 99.60–100.50; yesterday's range 97–103 is far away on both sides,
// so the day stays inside it: the core rules never open, the early pass does on the premarket level alone.
const at = (day: number, hh: number, mm: number) => Date.UTC(2026, 0, day, hh + 5, mm) / 1000;
type Step = number | { c: number; h?: number; l?: number };
function bars(start: number, steps: Step[], from: number): EBar[] {
  let prev = from;
  return steps.map((st, i) => {
    const c = typeof st === "number" ? st : st.c, o = prev;
    prev = c;
    return { t: start + i * 300, o, c, h: (typeof st === "object" && st.h) || Math.max(o, c) + 0.01, l: (typeof st === "object" && st.l) || Math.min(o, c) - 0.01, v: 1000 };
  });
}
const flat = (n: number, p: number): Step[] => Array.from({ length: n }, () => p);
const DAILY: EBar[] = [
  { t: at(9, 9, 30), o: 99, c: 100, h: 100.5, l: 98.8 },
  { t: at(12, 9, 30), o: 100, c: 99.5, h: 100.2, l: 99.1 },
  { t: at(13, 9, 30), o: 99.5, c: 100, h: 103, l: 97 },
];
const YESTERDAY = bars(at(13, 9, 30), flat(78, 100), 100);
const PREMARKET = bars(at(14, 8, 0), [{ c: 100.2, h: 100.5 }, { c: 100, l: 99.6 }, ...flat(16, 100.1)], 100);
// The 09:40 candle closes above the premarket high, a run up, then the pullback to the 8 EMA and the higher low.
const UP: Step[] = [100.2, 100.3, 100.7, 100.9, 101.1, 101.3, 101.5, 101.7, 101.5, 101.3, 101.1, 100.95, 101.05, 101.3, 101.6, 101.9];
// The same day upside down around 100.05, so the premarket range maps onto itself.
const flip = (b: EBar): EBar => ({ ...b, o: 200.1 - b.o, c: 200.1 - b.c, h: 200.1 - b.l, l: 200.1 - b.h });
const S = { ...DEFAULT_SETTINGS, emaMaxDistPct: 1 }, E = { ...EARLY_SETTINGS, emaMaxDistPct: 1 };
function both(steps: number, down = false) {
  const today = [...PREMARKET, ...bars(at(14, 9, 30), UP.slice(0, steps), 100.1)];
  const fiveMin = [...YESTERDAY, ...(down ? today.map(flip) : today)];
  const daily = down ? DAILY.map(flip) : DAILY;
  return { core: analyze({ symbol: "T", fiveMin, daily, settings: S }), early: analyze({ symbol: "T", fiveMin, daily, settings: E }) };
}
const triggers = (alerts: Alert[]) => alerts.filter((a) => a.kind === "TRIGGER");

describe("the early pass: a trend on its first broken level", () => {
  it("the core rules stay shut inside yesterday's range, the early pass fires on the pullback", () => {
    const { core, early } = both(UP.length);
    expect(triggers(core.alerts)).toHaveLength(0);
    expect(core.reason).toMatch(/Inside day/);
    const t = triggers(early.alerts);
    expect(t).toHaveLength(1);
    expect(t[0]!.plan).toMatchObject({ dir: "LONG", level: "PMH" });
    expect(t[0]!.plan!.entry).toBeGreaterThan(100.5);
  });
  it("is off by default", () => {
    expect(DEFAULT_SETTINGS.early).toBe(false);
  });
  it("walks from trend starting to the entry, naming the broken level and the one still ahead", () => {
    const stages = UP.map((_, i) => { const { core, early } = both(i + 1); return earlyRead(core, early)?.stage ?? "-"; });
    // Nothing on the break candle itself; the trend is listed once that candle has closed.
    expect(stages.slice(0, 4)).toEqual(["-", "-", "-", "-"]);
    expect(stages).toContain("TREND");
    expect(stages.indexOf("TREND")).toBeLessThan(stages.indexOf("ENTER"));
    const at = stages.indexOf("ENTER"), { core, early } = both(at + 1), r = earlyRead(core, early)!;
    expect(r).toMatchObject({ dir: "LONG", broke: { name: "PMH", price: 100.5 }, next: { name: "PDH", price: 103 } });
    expect(r.entry?.late).toBeNull();
  });
  it("reverses for puts", () => {
    const stages = UP.map((_, i) => { const { core, early } = both(i + 1, true); return earlyRead(core, early); });
    // The puts entry needs its own rejection wick, so the mirrored day is read up to the trend and its pullback.
    const trend = stages.find((r) => r?.stage === "TREND")!;
    expect(trend).toMatchObject({ dir: "SHORT", broke: { name: "PML", price: 99.6 }, next: { name: "PDL" } });
    expect(stages.some((r) => r?.dir === "LONG")).toBe(false);
  });
});

// A hand-built chart for the reads that need no replay: puts side, premarket 99–101, yesterday 95–105.
const T0 = at(14, 10, 30);
const candle = (c: number, e8: number) => ({ t: T0, o: c, h: c, l: c, c, e8, e20: e8, e21: e8, vwap: null });
const chart = (over: Partial<Analysis> = {}): Analysis => ({
  symbol: "T", price: 99.8, state: "CHOP", dir: null, reason: "In the middle", levels: { PMH: 101, PML: 99, PDH: 105, PDL: 95 }, broken: null,
  ema8: 100.2, ema20: 100.2, ema21: 100.2, vwap: null, nearest: null, dayType: "INSIDE", rr: null, aPlus: false, plan: null,
  hod: 101.2, lod: 99.6, stopOuts: 0, premarket: false, alerts: [], sides: [], updated: T0,
  candles: [candle(100.4, 100.6), candle(100.0, 100.4), candle(99.8, 100.2)], ...over,
});

describe("turnRead: a heads-up before the first level breaks", () => {
  it("lists puts in the middle after the high was tested and two 10-minute closes sit under the 8 EMA", () => {
    expect(turnRead(chart())).toMatchObject({ dir: "SHORT", stage: "TURN", broke: null, watch: { name: "PML", at: 99 } });
  });
  it("needs the high to have been tested", () => {
    expect(turnRead(chart({ hod: 100.5 }))).toBeNull();
  });
  it("needs both closes under the 8 EMA", () => {
    expect(turnRead(chart({ candles: [candle(100.8, 100.6), candle(100.0, 100.4), candle(99.8, 100.2)] }))).toBeNull();
  });
  it("is nothing once price has left the middle, or late in the day", () => {
    expect(turnRead(chart({ price: 98.9 }))).toBeNull();
    expect(turnRead(chart({ updated: at(14, 15, 45) }))).toBeNull();
  });
  it("is too far when the level to break is more than the reach away", () => {
    expect(ELLY_CONFIG.early.reachPct).toBe(2);
    expect(turnRead(chart({ levels: { PMH: 101, PML: 97, PDH: 105, PDL: 95 } }))).toBeNull();
  });
  it("reverses for calls", () => {
    const up = chart({ price: 100.6, ema8: 100.3, hod: 100.7, lod: 98.95, candles: [candle(100.2, 100.0), candle(100.5, 100.2), candle(100.6, 100.3)] });
    expect(turnRead(up)).toMatchObject({ dir: "LONG", watch: { name: "PMH", at: 101 } });
  });
});

describe("earlyRead: what it leaves to the core lanes", () => {
  const early = chart({ state: "WATCH", dir: "SHORT", price: 98.5, ema8: 98.9, broken: { name: "PML", price: 99, at: T0 } });
  it("lists a first-level trend the core rules call no trade", () => {
    expect(earlyRead(chart({ price: 98.5 }), early)).toMatchObject({ stage: "TREND", dir: "SHORT", next: { name: "PDL", price: 95 } });
  });
  it("is nothing once the core rules have the setup or already traded it that way", () => {
    expect(earlyRead(chart({ price: 98.5, state: "WATCH", dir: "SHORT" }), early)).toBeNull();
    expect(earlyRead(chart({ price: 98.5, alerts: [{ id: "x", symbol: "T", t: T0, kind: "TRIGGER", dir: "SHORT", text: "" }] }), early)).toBeNull();
  });
  it("is nothing when the newest price gave the broken level back", () => {
    expect(earlyRead(chart({ price: 99.2 }), { ...early, price: 99.2 })).toBeNull();
  });
  it("a stop-out the other way does not hide it; an earlier early entry the same way does", () => {
    expect(earlyRead(chart({ price: 98.5 }), { ...early, stopOuts: 1 })?.stage).toBe("TREND");
    expect(earlyRead(chart({ price: 98.5 }), { ...early, alerts: [{ id: "x", symbol: "T", t: T0, kind: "TRIGGER", dir: "SHORT", text: "" }] })).toBeNull();
  });
});

// The scan's rough pick: 5-minute closes, premarket 99–101, yesterday 95–105.
const OPEN = 1_000_000;
const feed = (symbol: string, session: number[]): GapFeed => {
  const pre = [...Array.from({ length: 10 }, () => 99), ...Array.from({ length: 10 }, () => 101), 100];
  return { symbol, name: symbol, prev: 100, open: OPEN, yHi: 105, yLo: 95, t: [...pre.map((_, i) => OPEN - (pre.length - i) * 300), ...session.map((_, i) => OPEN + i * 300)], c: [...pre, ...session] };
};
const scan = (f: GapFeed) => earlyScan(gapOf(f)!, OPEN + (f.t.length - 21) * 300);
describe("earlyScan: which stocks the board follows for an early read", () => {
  it("picks a stock under its premarket low and the 8 EMA while yesterday's low still holds", () => {
    expect(scan(feed("DN", [100, 99.5, 98.5, 98.2]))).toMatchObject({ dir: "SHORT", kind: "TREND" });
    expect(scan(feed("UP", [100, 100.5, 101.5, 101.8]))).toMatchObject({ dir: "LONG", kind: "TREND" });
  });
  it("leaves a stock through yesterday's level too to the live list", () => {
    expect(scan(feed("FULL", [100, 98, 94.5, 94]))).toBeNull();
  });
  it("picks a heads-up in the middle off the tested high, and nothing that never tested it", () => {
    expect(scan(feed("TURN", [100.9, 101, 100.2, 100, 99.8, 99.7]))).toMatchObject({ dir: "SHORT", kind: "TURN" });
    expect(scan(feed("MID", [100.2, 100.1, 100, 99.9, 99.8, 99.7]))).toBeNull();
  });
  it("puts first-level trends ahead of heads-ups, the biggest move first", () => {
    const gaps = [feed("TURN", [100.9, 101, 100.2, 100, 99.8, 99.7]), feed("A", [100, 99.5, 98.5, 98.2, 98.2, 98.2]), feed("B", [100, 99.5, 98.5, 97.5, 97.5, 97.5])].map((f) => gapOf(f)!);
    expect(earlyBoard(gaps, OPEN + 6 * 300)).toEqual(["B", "A", "TURN"]);
    expect(earlyBoard(gaps, OPEN + 6 * 300, {}, 1)).toEqual(["B"]);
  });
});
