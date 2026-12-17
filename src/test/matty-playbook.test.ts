import { describe, expect, it } from "vitest";
import { MATTY_CONFIG } from "@/lib/matty/config";
import { ACTIVE_SETUPS, blindManSignal, boxSignal, findBox, findImpulse, gapSignal, getMoneySignal, latestPrice, rankSignals, scanTicker, type Candle, type Level } from "@/lib/matty/engine";
import { needsFiveMinute } from "@/lib/matty/intraday";

const BASE = Date.UTC(2026, 5, 1, 13, 30) / 1000;
type Row = [number, number, number, number];
const bars = (rows: Row[], step = 86400): Candle[] => rows.map(([o, h, l, c], i) => ({ t: BASE + i * step, end: BASE + i * step + (step === 86400 ? 23400 : step), o, h, l, c }));
const calm = (n: number): Row[] => Array.from({ length: n }, () => [105, 106, 104, 105]);
const cycle: Row[] = [[105, 108, 104, 107], [107, 110, 106, 109], [109, 110, 104, 105], [105, 106, 102, 103], [103, 104, 100, 101], [101, 106, 100, 105]];
const level = (p: number, major = true): Level => ({ tf: "D", kind: "resistance", low: p, high: p, mid: p, touches: major ? 3 : 1, lastTouch: BASE, major });
const validRows = (): Row[] => [...cycle, ...cycle, ...cycle, ...calm(2)];
const valid = () => bars(validRows());

describe("Matty playbook corrections", () => {
  it("scans Gap Fill as the sole 15m exception without restoring 1H boxes or levels", () => {
    const daily = bars([...Array.from({ length: 20 }, (): Row => [100, 101, 99, 100]), [96, 98, 95, 97]]);
    const t = daily.at(-1)!.t;
    const now = t + 1800;
    const firstPass = scanTicker("T", daily, [], [], now);
    expect(ACTIVE_SETUPS).toContain("Gap Fill");
    expect(firstPass.signals).toContainEqual(expect.objectContaining({ setup: "Gap Fill", tf: "15m" }));
    expect(needsFiveMinute(firstPass, firstPass.plan.dayAtr)).toBe(true);
    const five = bars([
      [96, 96.5, 95, 96], [96, 96.5, 95.5, 96], [96, 96.5, 95.5, 96],
      [96, 97, 95.5, 97], [97, 97, 96, 97], [97, 97, 96, 97],
    ], 300).map((b, i) => ({ ...b, t: t + i * 300, end: t + (i + 1) * 300 }));
    const result = scanTicker("T", daily, [], five, now);
    expect(result.signals).toContainEqual(expect.objectContaining({ setup: "Gap Fill", tf: "15m", confirmTf: "15m", status: "TRIGGERED" }));
    expect(result.signals.filter((s) => s.tf === "15m").every((s) => s.setup === "Gap Fill")).toBe(true);
    expect(result.signals.some((s) => s.tf === "1H" || s.confirmTf === "1H")).toBe(false);
    expect(result.levels.some((l) => l.tf === "1H")).toBe(false);
  });
  it("requires three separate confirmed bounces on both box edges", () => {
    expect(MATTY_CONFIG.boxMinTests).toBe(3);
    expect(findBox(valid(), 19)).toMatchObject({ top: 110, bottom: 100, topTests: 3, bottomTests: 3 });
    const two = bars([...cycle, ...cycle, ...calm(6)]);
    expect(findBox(two, 17)).toBeNull();
  });
  it("rejects three top bounces with only two bottom bounces", () => {
    const rows = [...cycle, ...cycle, ...cycle.map(([o, h, l, c]): Row => [Math.max(o, 103), h, Math.max(l, 103), Math.max(c, 103)])];
    expect(findBox(bars(rows), rows.length - 1)).toBeNull();
  });
  it("does not recount consecutive edge candles as new taps", () => {
    const rows: Row[] = [...calm(4), ...Array.from({ length: 6 }, (): Row => [105, 110, 100, 105]), ...calm(5)];
    expect(findBox(bars(rows), rows.length - 1)).toBeNull();
  });
  it("uses the next two major levels as box targets, never minor waypoints", () => {
    const s = boxSignal("T", "D", bars([...validRows(), [105, 113, 104, 112]]), 112, [], [level(111, false), level(115), level(120)], []);
    expect(s).toMatchObject({ status: "TRIGGERED", trigger: 110, t1: 115, t2: 120 });
  });
  it("does not invent box-height targets when no major target exists", () => {
    const s = boxSignal("T", "D", bars([...validRows(), [105, 113, 104, 112]]), 112, [], [level(115, false)], []);
    expect(s).toMatchObject({ status: "TRIGGERED", t1: null, t2: null });
  });
  it("keeps gap fills on Watch without a confirming 15m close", () => {
    const daily = bars([...Array.from({ length: 20 }, (): Row => [100, 101, 99, 100]), [96, 98, 95, 97]]);
    const t = daily.at(-1)?.t;
    if (t === undefined) throw new Error("Missing gap day");
    const m15 = bars([[96, 96.5, 95, 96], [96, 96.5, 95.5, 96.5]], 900).map((b, i) => ({ ...b, t: t + i * 900, end: t + (i + 1) * 900 }));
    expect(gapSignal("T", daily, m15, 96.5, [])?.status).not.toBe("TRIGGERED");
    const confirmed = m15.map((b, i) => i === 1 ? { ...b, h: 97, c: 97 } : b);
    expect(gapSignal("T", daily, confirmed, 97, [])?.status).toBe("TRIGGERED");
    expect(gapSignal("T", daily, confirmed, 96, [])?.status).toBe("WATCH");
  });
  it("requires Blind Man to close past the entire swept zone, not just its midpoint", () => {
    const lv: Level = { ...level(100), kind: "support", low: 99.8, high: 100.2, mid: 100 };
    const m5 = bars([...Array.from({ length: 10 }, (): Row => [101, 101.3, 100.7, 101]), [101, 101.1, 99.2, 100.1]], 300);
    expect(blindManSignal("T", [lv], m5, 100.1, 2, [])?.status).toBe("READY");
    const confirmed = [...m5, { t: BASE + 3300, end: BASE + 3600, o: 100.1, h: 100.8, l: 99.9, c: 100.7 }];
    expect(blindManSignal("T", [lv], confirmed, 100.7, 2, [])?.status).toBe("TRIGGERED");
    expect(blindManSignal("T", [lv], confirmed, 99, 2, [])?.status).not.toBe("TRIGGERED");
  });
  it("does not make Get Money entries from one-touch trapped levels", () => {
    const quiet = [...calm(16), ...cycle];
    const daily = bars([...quiet, [105, 125, 104, 124]]);
    expect(getMoneySignal("T", "D", daily, daily, [], "1H", 124, [])).toBeNull();
  });
  it("keeps minor levels out of the two-way entry plan", () => {
    const daily = bars([...calm(16), ...cycle]);
    const r = scanTicker("T", daily, [], [], BASE + 100 * 86400);
    expect(r.levels.some((l) => !l.major)).toBe(true);
    expect(r.plan.above).toBeNull();
    expect(r.plan.below).toBeNull();
  });
  it("ranks longer and taller boxes first when the playbook priorities are tied", () => {
    const s = boxSignal("T", "D", valid(), 105, [], [], []);
    if (!s) throw new Error("Expected box");
    const short = { ...s, ticker: "SHORT", boxBars: 18, boxHeight: 10 };
    const long = { ...s, ticker: "LONG", boxBars: 30, boxHeight: 10 };
    const tall = { ...long, ticker: "TALL", boxHeight: 12 };
    expect(rankSignals([short, long, tall]).map((x) => x.ticker)).toEqual(["TALL", "LONG", "SHORT"]);
  });
  it("uses the newest regular price even when the five-minute feed is older", () => {
    const hourly = bars([[105, 108, 104, 107]], 3600).map((b) => ({ ...b, t: BASE + 3600 }));
    const oldFive = bars([[105, 106, 104, 105]], 300);
    expect(latestPrice([], hourly, oldFive)).toBe(107);
    const afterHours = { ...hourly[0], t: BASE + 8 * 3600, o: 107, h: 200, l: 106, c: 200 };
    expect(latestPrice([], [...hourly, afterHours], oldFive)).toBe(107);
  });
  it("reads a Get Money impulse from a burst of candles, not only one giant candle", () => {
    // Three up candles of 3 points each: none is abnormal alone, together they travel 9 points on a 2-point ATR.
    const rows: Row[] = [...calm(20), [105, 108.2, 104.8, 108], [108, 111.2, 107.8, 111], [111, 114.2, 110.8, 114]];
    expect(findImpulse(bars(rows), "D")).toMatchObject({ up: true, start: 105, close: 114, high: 114.2, low: 104.8 });
    expect(findImpulse(bars(calm(23)), "D")).toBeNull();
  });
  it("fades a Get Money impulse at a trapped level touched twice", () => {
    expect(MATTY_CONFIG.trappedMinTouches).toBe(2);
    // Two prior highs at 110 and lows at 100, then one giant candle up from 105 to 120 that traps the 110 highs.
    const before: Row[] = [...calm(14), ...cycle, ...cycle, ...calm(2)];
    const d = bars([...before, [105, 121, 104.5, 120]]);
    const sig = getMoneySignal("T", "D", d, d, [], "1H", 119, []);
    expect(sig).toMatchObject({ setup: "Get Money", side: "Puts" });
    expect(sig!.zoneHigh).toBeLessThan(121);
    expect(sig!.touches).toBeGreaterThanOrEqual(2);
  });
});
