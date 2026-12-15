import { describe, expect, it } from "vitest";
import { et, type EBar } from "@/lib/elly/engine";
import { candleClosesIn, candlesOf, cleanSizes, ellyView, emaOf, focusedView, INITIAL_SIZES, potterBars, potterView, SHARED_SIZES, sessionDay, sizeWord } from "@/lib/trio";

// Two December sessions of 5-minute bars (04:00–20:00 ET; New York is UTC-5), price drifting up a cent a bar.
const dayStart = (d: number) => Date.UTC(2026, 11, d, 9, 0) / 1000;
const session = (d: number, base: number, untilMin = 1200): EBar[] => {
  const out: EBar[] = [];
  for (let m = 240; m < untilMin; m += 5) { const p = base + (m - 240) / 500; out.push({ t: dayStart(d) + (m - 240) * 60, o: p, h: p + 0.05, l: p - 0.05, c: p + 0.01, v: 1000 }); }
  return out;
};
const feed = [...session(14, 100), ...session(15, 102, 660)];

describe("FoELYDPot defaults", () => {
  it("opens Focused on 15, EllyD on 10 and Potter on 30 minutes", () => {
    expect(INITIAL_SIZES).toEqual({ focused: 15, elly: 10, potter: 30 });
  });
  it("offers 5 and 10 on Focused, 5 and 15 on EllyD, 10 and 15 on Potter", () => {
    expect(cleanSizes({ focused: 5, elly: 15, potter: 10 })).toEqual({ focused: 5, elly: 15, potter: 10 });
    expect(cleanSizes({ focused: 10, elly: 5, potter: 15 })).toEqual({ focused: 10, elly: 5, potter: 15 });
    expect(cleanSizes({ focused: 30, elly: 30, potter: 5 })).toEqual(INITIAL_SIZES);
  });
  it("offers 2 hr on Potter only", () => {
    expect(cleanSizes({ focused: 120, elly: 120, potter: 120 })).toEqual({ focused: 15, elly: 10, potter: 120 });
    expect(sizeWord(120)).toBe("2 hr");
  });
  it("can put all three charts on 10 or 15 minutes", () => {
    expect(SHARED_SIZES).toEqual([10, 15]);
  });
});

describe("FoELYDPot candles", () => {
  it("cuts candles on the New York clock", () => {
    const c = candlesOf(session(15, 102), 15).filter((b) => b.min >= 570 && b.min < 960);
    expect(c).toHaveLength(26);
    expect(c[0]!.min).toBe(570);
    expect(et(c[0]!.t).min).toBe(570);
    expect(candlesOf(session(15, 102), 10).filter((b) => b.min >= 570 && b.min < 960)).toHaveLength(39);
  });
  it("starts an EMA on the first value", () => {
    expect(emaOf([10, 10, 10], 13)[2]).toBeCloseTo(10);
    expect(emaOf([7, 9], 13)[0]).toBe(7);
    expect(emaOf([10, 12], 3)[1]).toBeCloseTo(11);
  });
  it("cuts Potter candles with their closing time", () => {
    const b = potterBars(session(15, 102), 30);
    expect(b[0]!.end - b[0]!.t).toBe(1800);
    expect(b).toHaveLength(32);
  });
});

describe("FoELYDPot views", () => {
  it("Focused shows today's regular session with levels from yesterday and the premarket", () => {
    const v = focusedView(feed, [], 15);
    expect(v.day).toBe("2026-12-15");
    expect(v.bars.every((b) => b.day === "2026-12-15" && b.min >= 570)).toBe(true);
    expect(v.bars).toHaveLength(6);
    expect(v.emas).toHaveLength(3);
    expect(v.emas[0]).toHaveLength(6);
    const y = session(14, 100).filter((b) => { const m = et(b.t).min; return m >= 570 && m < 960; });
    expect(v.levels.PDH).toBeCloseTo(Math.max(...y.map((b) => b.h)));
    expect(v.levels.PML).toBeCloseTo(102 - 0.05);
  });
  it("falls back to the last finished session before the bell", () => {
    const early = [...session(14, 100), ...session(15, 102, 400)];
    expect(sessionDay(early)).toBe("2026-12-14");
    expect(focusedView(early, [], 15).bars).toHaveLength(26);
    expect(ellyView("X", early, [], 10).bars.length).toBeGreaterThan(30);
  });
  it("EllyD draws the same session and levels on every candle size", () => {
    const ten = ellyView("X", feed, [], 10), five = ellyView("X", feed, [], 5), fifteen = ellyView("X", feed, [], 15);
    expect(ten.bars).toHaveLength(9);
    expect(five.bars).toHaveLength(18);
    expect(fifteen.bars).toHaveLength(6);
    expect(five.a.levels).toEqual(ten.a.levels);
    expect(five.e8).toHaveLength(18);
    expect(five.vwap.at(-1)).toBeCloseTo(ten.vwap.at(-1)!, 6);
  });
});

describe("FoELYDPot Potter 2 hr", () => {
  it("cuts 2-hour candles from the history and reads closed candles only", () => {
    const history = [...session(10, 96), ...session(11, 98), ...session(14, 100), ...session(15, 102, 660)];
    const now = history.at(-1)!.t + 300;
    const v = potterView("X", history.slice(-200), 120, now, history);
    expect(v.bars.length).toBeGreaterThanOrEqual(20);
    expect(v.bars.every((b) => b.end <= now && b.end - b.t <= 7200)).toBe(true);
    expect(v.price).toBeCloseTo(history.at(-1)!.c);
  });
});

describe("FoELYDPot candle countdown", () => {
  // Tue Dec 15 2026, New York time (UTC-5).
  const at = (h: number, m: number, s = 0, d = 15) => Date.UTC(2026, 11, d, h + 5, m, s) / 1000;
  it("counts down to the next close of the picked candle size", () => {
    expect(candleClosesIn(at(10, 7, 30), 15)).toBe(450);
    expect(candleClosesIn(at(10, 7, 30), 10)).toBe(150);
    expect(candleClosesIn(at(10, 7, 30), 5)).toBe(150);
    expect(candleClosesIn(at(10, 7, 30), 30, true)).toBe(1350);
    expect(candleClosesIn(at(10, 0, 0), 15)).toBe(900);
  });
  it("closes 2-hour candles on even hours", () => {
    expect(candleClosesIn(at(11, 30), 120, true)).toBe(1800);
  });
  it("shows nothing while that chart's market is shut", () => {
    expect(candleClosesIn(at(9, 0), 15)).toBeNull();
    expect(candleClosesIn(at(16, 0), 15)).toBeNull();
    expect(candleClosesIn(at(9, 0), 30, true)).toBe(1800);
    expect(candleClosesIn(at(20, 0), 30, true)).toBeNull();
    expect(candleClosesIn(at(11, 0, 0, 12), 15)).toBeNull();
  });
});
