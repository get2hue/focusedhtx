import { describe, expect, it } from "vitest";
import { analyzeTf, dailyCloseEntries, rankSignals, type Signal, type TfBar } from "@/lib/potter/engine";
import { POTTER_CONFIG } from "@/lib/potter/config";
import { swingLadder, swingStage } from "@/lib/potter/swing";

// A clear move down from 160 to 100, then a box bouncing between 100 and 102: untouched empty space above it.
const CLOSES = [150, 140, 130, 120, 110, 100, 102, 100, 102, 100, 102, 100, 102, 101];
const boxBars = (): TfBar[] => CLOSES.map((c, i) => { const o = CLOSES[i - 1] ?? 160; return { t: i * 3600, end: (i + 1) * 3600, o, c, h: Math.max(o, c) + 0.05, l: Math.min(o, c) - 0.05 }; });
// Wednesday June 10 2026 (daylight time): the 24H candle ends at 20:00 ET = June 11 00:00 UTC.
const DAY_END = Date.UTC(2026, 5, 11, 0, 0) / 1000, at = (h: number, m = 0) => DAY_END - (20 - h) * 3600 + m * 60;
const day = (end: number, o: number, c: number): TfBar => ({ t: end - 16 * 3600, end, o, c, h: Math.max(o, c) + 0.1, l: Math.min(o, c) - 0.1 });
const days = (prevClose: number, close: number) => [day(DAY_END - 2 * 86400, 101, 101), day(DAY_END - 86400, 101, prevClose), day(DAY_END, prevClose, close)];
const cands = (live: number) => [{ tf: "W" as const, list: [analyzeTf("TEST", "W", boxBars(), live)] }];
const read = (nowSec: number, prevClose: number, close: number, live = close) => dailyCloseEntries("TEST", cands(live), days(prevClose, close), nowSec, live);

describe("Potter end-of-day swing entry (24H candle body close)", () => {
  it("has a Weekly box with untouched space above to read", () => {
    const an = analyzeTf("TEST", "W", boxBars(), 101);
    expect(an.box?.kind).toBe("BOX");
    expect(an.box?.top).toBe(102);
    expect(an.box?.impulse?.dir).toBe(-1);
  });
  it("is Holding before 15:30 ET, Closing from 15:30, and Closed once the 24H candle has closed outside the wall", () => {
    expect(read(at(11), 101, 104)[0]?.swing?.phase).toBe("HOLDING");
    expect(read(at(15, 29), 101, 104)[0]?.swing?.phase).toBe("HOLDING");
    expect(read(at(15, 30), 101, 104)[0]?.swing?.phase).toBe("CLOSING");
    const closed = read(at(21), 101, 104)[0]!;
    expect(closed.swing).toEqual({ phase: "CLOSED", closeAt: DAY_END });
    expect(closed).toMatchObject({ dir: "Long", setup: "Breakout", status: "TRIGGERED", trigger: 104, stop: 102, triggerTf: "24H", tf: "W" });
  });
  it("waits at the wall, with the wall as the stop, while the candle is still open", () => {
    expect(read(at(15, 45), 101, 104)[0]).toMatchObject({ status: "READY", trigger: 102, stop: 102 });
  });
  it("needs the close outside: a candle back inside the box is no entry", () => {
    expect(read(at(21), 101, 101.5)).toEqual([]);
  });
  it("is that day's own break: a day that was already outside is a past entry", () => {
    expect(read(at(21), 104, 105)).toEqual([]);
  });
  it("drops out once price is back inside the box", () => {
    expect(read(at(21), 101, 104, 101)).toEqual([]);
  });
  it("only trades toward the untouched empty space: a close under the floor here is not listed", () => {
    expect(read(at(21), 101, 98)).toEqual([]);
  });
  it("keeps the finished day until the next regular session opens, then reads the new day", () => {
    const next = [...days(101, 104), day(DAY_END + 86400, 104, 103.8)];
    const pre = dailyCloseEntries("TEST", cands(103.8), next, DAY_END + 12 * 3600, 103.8); // 08:00 ET
    expect(pre[0]?.swing).toEqual({ phase: "CLOSED", closeAt: DAY_END });
    expect(dailyCloseEntries("TEST", cands(103.8), next, DAY_END + 14 * 3600, 103.8)).toEqual([]); // 10:00 ET: yesterday already closed outside
  });
  it("reads only the swing timeframes and can be switched off", () => {
    expect(dailyCloseEntries("TEST", [{ tf: "4H", list: cands(104)[0]!.list }], days(101, 104), at(21), 104)).toEqual([]);
    expect(dailyCloseEntries("TEST", cands(104), days(101, 104), at(21), 104, { ...POTTER_CONFIG, dailyCloseEntries: false })).toEqual([]);
  });
});

describe("Potter swing rules from the playbook", () => {
  it("reads a Weekly or 24H consolidation from three candles after the move (six elsewhere), still needing two bounces per wall to be a box", () => {
    expect(POTTER_CONFIG.minBoxBarsByTf).toEqual({ W: 3, "24H": 3 });
    expect(POTTER_CONFIG.minBoxBars).toBe(6);
    const after = (n: number): TfBar[] => {
      const closes = [150, 140, 130, 120, 110, 100];
      for (let i = 0; i < n; i++) closes.push(i % 2 ? 100 : 102);
      return closes.map((c, i) => { const o = closes[i - 1] ?? 160; return { t: i * 3600, end: (i + 1) * 3600, o, c, h: Math.max(o, c) + 0.05, l: Math.min(o, c) - 0.05 }; });
    };
    // Three candles in: the swing charts already draw the consolidation (one bounce a side, so a range); the 1H has nothing yet.
    expect(analyzeTf("TEST", "1H", after(3), 101).state).toBe("UNBOXABLE");
    for (const tf of ["W", "24H"] as const) expect(analyzeTf("TEST", tf, after(3), 101)).toMatchObject({ state: "RANGE", signal: null });
    expect(analyzeTf("TEST", "24H", after(5), 101).state).toBe("BOX");
  });
  it("ranks a Weekly setup ahead of the same setup on a short timeframe", () => {
    const base = read(at(21), 101, 104)[0]!;
    const w: Signal = { ...base, status: "WATCH", flags: [] }, h: Signal = { ...w, tf: "2H", ticker: "B" };
    expect(rankSignals([h, w]).map((s) => s.tf)).toEqual(["W", "2H"]);
    const withSwing: Signal = { ...h, ticker: "C", flags: ["With the Weekly setup"] }, against: Signal = { ...h, ticker: "D", flags: ["Against the Weekly setup"] };
    expect(rankSignals([against, h, withSwing]).map((s) => s.ticker)).toEqual(["C", "B", "D"]);
  });
});

describe("Potter swing board order", () => {
  const base = read(at(21), 101, 104)[0]!;
  const mk = (ticker: string, over: Partial<Signal>): Signal => ({ ...base, ticker, ...over });
  const { swing: _s, ...plain } = base;
  const sig = (ticker: string, over: Partial<Signal>): Signal => ({ ...plain, ticker, firedAt: null, ...over });
  it("names each stage from the signal", () => {
    expect(swingStage(base)).toBe("CLOSED");
    expect(swingStage(sig("A", { status: "TRIGGERED" }))).toBe("FIRED");
    expect(swingStage(sig("A", { status: "WATCH" }))).toBe("WATCH");
  });
  it("lists Fired, Closing, Ready, Holding, Closed, then Watch nearest the wall first, one row per ticker and timeframe", () => {
    const res = [{ byTf: [], summary: {} as never, signals: [
      sig("FAR", { status: "WATCH", trigger: 102, live: 99 }), sig("NEAR", { status: "WATCH", trigger: 102, live: 101.8 }),
      sig("RDY", { status: "READY", trigger: 102, live: 102.5 }), sig("FIRE", { status: "TRIGGERED", stop: 102, live: 103 }),
      sig("SHORT", { tf: "4H", status: "TRIGGERED" }), sig("BOTH", { status: "WATCH", trigger: 102, live: 101.9 }),
    ], swing: [mk("EOD", { swing: { phase: "CLOSING", closeAt: DAY_END } }), mk("HOLD", { swing: { phase: "HOLDING", closeAt: DAY_END } }), mk("DONE", {}), mk("BOTH", {})] }];
    const rows = swingLadder(res);
    expect(rows.map((r) => r.s.ticker)).toEqual(["FIRE", "EOD", "RDY", "HOLD", "BOTH", "DONE", "NEAR", "FAR"]);
    expect(rows.find((r) => r.s.ticker === "NEAR")!.awayPct).toBeCloseTo(0.196, 2);
    expect(rows.find((r) => r.s.ticker === "RDY")!.awayPct).toBeLessThan(0);
  });
});
