import { describe, expect, it } from "vitest";
import { MATTY_CONFIG } from "@/lib/matty/config";
import { applyFlow, blindManSignal, boxSignal, findLevels, gapSignal, getMoneySignal, noChase, to15m, type Candle, type FlowOrder, type Level } from "@/lib/matty/engine";

// 09:30 ET on Monday 1 June 2026 (daylight time).
const BASE = Date.UTC(2026, 5, 1, 13, 30) / 1000;
type OHLC = [o: number, h: number, l: number, c: number];
const series = (rows: OHLC[], stepSec: number, start = BASE): Candle[] => rows.map(([o, h, l, c], i) => ({ t: start + i * stepSec, o, h, l, c, end: start + (i + 1) * stepSec }));
const days = (rows: OHLC[]) => series(rows, 86400).map((b) => ({ ...b, end: b.t + 6.5 * 3600 }));
const flat = (n: number, p: number, half = 0.5): OHLC[] => Array.from({ length: n }, () => [p, p + half, p - half, p] as OHLC);
/** A sideways range between 100 and 110 with three tests of each side. */
const boxRows = (): OHLC[] => {
  const closes = [102, 105, 108, 109, 106, 103, 101, 102, 105, 108, 109, 106, 103, 101, 102, 105, 108, 109, 106, 103, 101, 104, 105];
  return closes.map((c, i) => { const o = closes[i - 1] ?? c; return [o, Math.min(110, Math.max(o, c) + 1), Math.max(100, Math.min(o, c) - 1), c] as OHLC; });
};
const level = (low: number, high: number): Level => ({ tf: "D", kind: "support", low, high, mid: (low + high) / 2, touches: 3, lastTouch: BASE, major: true });

describe("Matty level engine", () => {
  it("(a) a zone touched three times is trade-grade and a single touch is not", () => {
    // Three peaks at ~120 and one lone peak at 140, separated by dips.
    const rows: OHLC[] = [];
    for (const peak of [120, 120.2, 119.9, 140]) rows.push([100, 101, 99, 100], [100, 106, 99, 105], [105, peak + 0.5, 104, peak], [peak, peak, 100, 101], [101, 102, 99, 100]);
    // A wick alone does not set a level: this spike to 160 closes back at 101.
    rows.push([100, 101, 99, 100], [100, 160, 99, 101], [101, 102, 99, 100], [100, 101, 99, 100]);
    const res = findLevels(days(rows), "D").filter((l) => l.kind === "resistance");
    const three = res.find((l) => l.low >= 119 && l.high <= 121), one = res.find((l) => l.high >= 139);
    expect(three?.touches).toBe(3);
    expect(three?.major).toBe(true);
    expect(one?.touches).toBe(1);
    expect(one?.major).toBe(false);
    expect(res.some((l) => l.high > 141)).toBe(false);
  });
});

describe("Matty setups", () => {
  it("(b) a box breakout fires on a close above the top, not on a wick", () => {
    const wick = days([...boxRows(), [104, 113, 103, 108]]);
    const close = days([...boxRows(), [104, 113, 103, 112]]);
    expect(boxSignal("T", "D", wick, 108, [], [], [])?.status).not.toBe("TRIGGERED");
    const fired = boxSignal("T", "D", close, 112, [], [], []);
    expect(fired).toMatchObject({ status: "TRIGGERED", side: "Calls", trigger: 110, stop: 110 });
  });

  it("(b2) price through the box top inside the forming candle is Ready, however far, never Fired", () => {
    const box = days(boxRows());
    expect(boxSignal("T", "D", box, 105, [], [], [])?.status).toBe("WATCH");
    expect(boxSignal("T", "D", box, 109.8, [], [], [])).toMatchObject({ status: "READY", side: "Calls", trigger: 110 });
    expect(boxSignal("T", "D", box, 116, [], [], [])).toMatchObject({ status: "READY", side: "Calls", trigger: 110 });
    expect(boxSignal("T", "D", box, 94, [], [], [])).toMatchObject({ status: "READY", side: "Puts", trigger: 100 });
  });

  it("(c) a gap fill needs the 15-minute confirmation", () => {
    // Yesterday closed 100; today gapped down to 96 and has not traded back to 100.
    const daily = days([...flat(20, 100), [96, 98, 95, 97]]);
    const gapDay = daily[daily.length - 1]!.t;
    const first: OHLC = [96, 96.5, 95, 96]; // first 15 minutes: high 96.5 stands in front of the fill
    const m15 = (rows: OHLC[]) => to15m(series(rows, 900, gapDay));
    const waiting = gapSignal("T", daily, m15([first, [96, 96.4, 95.5, 96.2]]), 96.2, []);
    expect(waiting?.status).not.toBe("TRIGGERED");
    expect(gapSignal("T", daily, [], 96.2, [])?.status).toBe("WATCH");
    // Through the level before any 15-minute candle has closed beyond it: the heads-up, not the entry.
    expect(gapSignal("T", daily, m15([first, [96, 96.4, 95.5, 96.2]]), 96.9, [])?.status).toBe("READY");
    const fired = gapSignal("T", daily, m15([first, [96, 97.2, 95.9, 97]]), 97, []);
    expect(fired).toMatchObject({ status: "TRIGGERED", side: "Calls", trigger: 96.5, t1: 98, t2: 100 });
    // Still short of Target 1: the entry stands. Price already at Target 1: too late, shown as Watch.
    expect(noChase([{ ...fired! }], 97)[0]!.status).toBe("TRIGGERED");
    expect(noChase([{ ...fired! }], 98.2)[0]!.status).toBe("WATCH");
  });

  it("(d) a Get Money impulse is faded, never bought as a breakout", () => {
    // Quiet days with prior highs near 104 and lows near 96, then one huge candle up from 100 to 119.
    const quiet: OHLC[] = [];
    for (let k = 0; k < 6; k++) quiet.push([100, 101, 99, 100], [100, 104, 99.5, 103], [103, 103.5, 99, 100], [100, 100.5, 96, 97], [97, 100.5, 96.5, 100]);
    const daily = days([...quiet, [100, 120, 99.5, 119]]);
    const impulseEnd = daily[daily.length - 1]!.end;
    const hourly = (closes: number[]) => series(closes.map((c, i) => [closes[i - 1] ?? 119, Math.max(closes[i - 1] ?? 119, c) + 0.2, Math.min(closes[i - 1] ?? 119, c) - 0.2, c] as OHLC), 3600, impulseEnd);
    const stretched = getMoneySignal("T", "D", daily, daily, hourly([118, 117]), "1H", 117, []);
    expect(stretched).toMatchObject({ status: "WATCH", side: "Puts", stop: 120 });
    // A setup that has not fired still carries the candles for its chart.
    expect(stretched!.bars.length).toBeGreaterThan(1);
    const fired = getMoneySignal("T", "D", daily, daily, hourly([110, 105, 103]), "1H", 103, []);
    expect(fired).toMatchObject({ status: "TRIGGERED", side: "Puts", stop: 120 });
    expect(fired!.trigger).toBeLessThan(105);
    expect(fired!.t1!).toBeLessThan(fired!.trigger);
    // Price back above the whole trapped level: the fade was taken back and is no longer fired.
    expect(getMoneySignal("T", "D", daily, daily, hourly([110, 105, 103]), "1H", 108, [])?.status).not.toBe("TRIGGERED");
    // A new high after the impulse must not turn it into a calls signal.
    const breakout = getMoneySignal("T", "D", days([...quiet, [100, 120, 99.5, 119], [119, 125, 118, 124]]), daily, [], "1H", 124, []);
    expect(breakout?.side ?? "Puts").toBe("Puts");
  });

  it("(e) Blind Man needs a wick sweep and fires only on a 5-minute close back over the level", () => {
    const lv = [level(99.8, 100.2)];
    const calm = flat(10, 101, 0.3);
    const run = (rows: OHLC[]) => blindManSignal("T", lv, series([...calm, ...rows], 300), rows[rows.length - 1]![3], 2, []);
    // Price sits just above the level without wicking through it: watch only.
    expect(run([[101, 101.2, 100.5, 100.6]])?.status).toBe("WATCH");
    // The wick is under the level but the candle has not closed back above it yet.
    expect(run([[101, 101.1, 99.2, 99.5]])?.status).toBe("READY");
    // The next 5-minute candle closes back above the level: long, stop just past the wick, target the session high.
    const fired = run([[101, 101.1, 99.2, 99.5], [99.5, 100.8, 99.4, 100.7]]);
    expect(fired).toMatchObject({ status: "TRIGGERED", side: "Calls", trigger: 100.7 });
    expect(fired!.stop).toBeLessThan(99.2);
    expect(fired!.stop).toBeGreaterThan(99);
    expect(fired!.t1).toBe(101.3);
    // No 5-minute candles at all (only bigger timeframes): no Blind Man trade.
    expect(blindManSignal("T", lv, [], 100.7, 2, [])).toBeNull();
  });

  it("(f) options flow alone produces no signal", () => {
    const order: FlowOrder = { ticker: "ZZZ", premium: 250_000, atAsk: true, otm: true, singleLeg: true, dte: 7, etfOrIndex: false, dividendStock: false };
    const out = applyFlow([], [order]);
    expect(out.signals).toEqual([]);
    expect(out.flowOnly).toEqual(["ZZZ"]);
    expect(applyFlow([], [{ ...order, premium: MATTY_CONFIG.flowPremium - 1 }]).flowOnly).toEqual([]);
    expect(applyFlow([], [{ ...order, singleLeg: false }]).flowOnly).toEqual([]);
  });
});
