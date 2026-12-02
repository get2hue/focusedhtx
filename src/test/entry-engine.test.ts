import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The 2-minute entry rules are read straight out of the standalone dashboard file.
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*ENTRY_ENGINE_START*/")[1]?.split("/*ENTRY_ENGINE_END*/")[0] ?? "";

type Bar = { ts: number; endTs: number; label: string; dateKey: string; session: string; closed: boolean; open: number; high: number; low: number; close: number };
type Lifecycle = { levelName: string; levelPrice: number; dir: string; armedTs: number; armedLabel: string; disarmedTs: number | null; gen: number };
type Entry = { dir: string; level: string; status: string; entryPrice: number; riskPrice?: number; targetPrice: number | null; targetLabel: string; stretched: boolean };
type Result = { entries: Entry[]; events: { eventType: string }[] };
const findEntries = new Function("fmtPrice", `${source}; return findEntries;`)((n: number) => n.toFixed(2)) as (o: Record<string, unknown>) => Result;

// [open, low, close, closed?] — the 13 EMA sits at 101, the 48 at 100.5 and the 200 at 100 (stacked and fanned for longs).
type Row = [number, number, number, boolean?];
const AWAY: Row = [101.8, 101.5, 102];
const TOUCH: Row = [101.2, 101.05, 101.4];
const FAIL: Row = [101.2, 100.8, 100.9];

// The first candle sets the day's high (far above everything unless a test says otherwise).
function run(rows: Row[], lifecycles: Lifecycle[], extra: Record<string, unknown> = {}, dayHigh = 120): Result {
  const bars2m: Bar[] = rows.map(([open, low, close, closed], i) => ({
    ts: i * 120, endTs: (i + 1) * 120, label: `b${i}`, dateKey: "D", session: "regular", closed: closed ?? true,
    open, low, close, high: i === 0 ? dayHigh : Math.max(open, close) + 0.05,
  }));
  const fill = (v: number) => rows.map(() => v);
  return findEntries({
    symbol: "SPY", todayDate: "D", bars2m, closes2: bars2m.map((b) => b.close),
    emas2: { ema13: fill(101), ema48: fill(100.5), ema200: fill(100) },
    lifecycles, pmh: null, pml: null, fanPct: 0.05, flags2m: [],
    targetAbove: () => ({ price: 110, label: "Res" }), targetBelow: () => null, ...extra,
  });
}
const armed = (levelName: string, over: Partial<Lifecycle> = {}): Lifecycle =>
  ({ levelName, levelPrice: 100.2, dir: "LONG", armedTs: 0, armedLabel: "09:45", disarmedTs: null, gen: 1, ...over });

describe("2-minute entries after a 15min break", () => {
  it("enters the moment price touches the 13 EMA on the first fresh pullback, at the 13 EMA price", () => {
    const r = run([AWAY, TOUCH], [armed("PDH")]);
    expect(r.entries.map((e) => [e.dir, e.entryPrice, e.status])).toEqual([["LONG", 101, "OPEN"]]);
  });

  it("does not wait for the 2m candle to close", () => {
    const r = run([AWAY, [101.2, 101.05, 101.4, false]], [armed("PDH")]);
    expect(r.entries.map((e) => [e.entryPrice, e.status])).toEqual([[101, "OPEN"]]);
  });

  it("needs an armed break and a move away first", () => {
    expect(run([AWAY, TOUCH], []).entries).toEqual([]);
    expect(run([TOUCH, TOUCH], [armed("PDH")]).entries).toEqual([]);
    expect(run([AWAY, [101.8, 101.5, 102, false]], [armed("PDH")]).entries).toEqual([]);
  });

  it("calls a false start at once when the touch candle closes through the 13 EMA", () => {
    const r = run([AWAY, FAIL], [armed("PDH")]);
    expect(r.entries.map((e) => [e.entryPrice, e.status, e.riskPrice])).toEqual([[101, "INVALIDATED", 100.9]]);
  });

  it("stays out when the 13 EMA is back under the broken level", () => {
    expect(run([AWAY, TOUCH], [armed("PDH", { levelPrice: 101.3 })]).entries).toEqual([]);
  });

  it("enters a held break even inside the premarket range, but stays out when the EMAs are not stacked", () => {
    expect(run([AWAY, TOUCH], [armed("PDH")], { pmh: 105, pml: 99 }).entries.map((e) => e.level)).toEqual(["PDH"]);
    const braided = { ema13: [101, 101], ema48: [101.2, 101.2], ema200: [100, 100] };
    expect(run([AWAY, TOUCH], [armed("PDH")], { emas2: braided }).entries).toEqual([]);
  });

  it("gives one entry when two levels broke the same way, named after yesterday's level", () => {
    const r = run([AWAY, TOUCH, AWAY, TOUCH], [armed("PMH"), armed("PDH")]);
    expect(r.entries.map((e) => e.level)).toEqual(["PDH"]);
  });

  it("gives one entry per break: later pullbacks on the same break are ignored", () => {
    expect(run([AWAY, TOUCH, AWAY, TOUCH, AWAY, TOUCH], [armed("PDH")]).entries).toHaveLength(1);
  });

  it("fails the trade on one 2m close through the 13 EMA, even after the level gave way", () => {
    const r = run([AWAY, TOUCH, AWAY, FAIL], [armed("PDH", { disarmedTs: 300 })]);
    expect(r.entries.map((e) => [e.status, e.riskPrice])).toEqual([["INVALIDATED", 100.9]]);
    expect(r.events.map((e) => e.eventType)).toEqual(["PULLBACK_ENTRY", "RISK_BREAK"]);
  });

  it("targets the nearer of the next zone and the day's high so far", () => {
    expect(run([AWAY, TOUCH], [armed("PDH")]).entries.map((e) => e.targetPrice)).toEqual([110]);
    expect(run([AWAY, TOUCH], [armed("PDH")], {}, 102.5).entries.map((e) => [e.targetPrice, e.targetLabel])).toEqual([[102.5, "High of day 102.50"]]);
    expect(run([AWAY, TOUCH], [armed("PDH")], { targetAbove: () => null }, 102.5).entries.map((e) => e.targetPrice)).toEqual([102.5]);
  });

  it("asks for the target as of the entry's time, so a later swing cannot become it", () => {
    const asked: number[] = [];
    run([AWAY, TOUCH], [armed("PDH")], { targetAbove: (_p: number, ts: number) => { asked.push(ts); return null; } });
    expect(asked).toEqual([120]);
  });

  it("marks an entry 0.6% or more beyond the 48 EMA as stretched", () => {
    expect(run([AWAY, TOUCH], [armed("PDH")]).entries.map((e) => e.stretched)).toEqual([false]);
    const wide = { ema13: [101, 101], ema48: [100.3, 100.3], ema200: [100, 100] };
    expect(run([AWAY, TOUCH], [armed("PDH")], { emas2: wide }).entries.map((e) => e.stretched)).toEqual([true]);
  });

  it("takes no new entry while a trade is open, then allows the next break's entry", () => {
    const second = armed("PMH", { armedTs: 240, gen: 2 });
    const open = run([AWAY, TOUCH, AWAY, TOUCH], [armed("PDH"), second]);
    expect(open.entries).toHaveLength(1);
    const after = run([AWAY, TOUCH, FAIL, AWAY, TOUCH], [armed("PDH"), armed("PMH", { armedTs: 360, gen: 2 })]);
    expect(after.entries.map((e) => [e.level, e.status])).toEqual([["PDH", "INVALIDATED"], ["PMH", "OPEN"]]);
  });
});
