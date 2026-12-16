import { findStructures } from "@/lib/potter/engine";
import { POTTER_CONFIG } from "@/lib/potter/config";
import { describe, expect, it } from "vitest";
import { et, type EBar } from "@/lib/elly/engine";
import { candleClosesIn, candlesOf, cleanSizes, ellyView, emaOf, focusedView, INITIAL_SIZES, potterBars, potterView, SHARED_SIZES, sessionDay, sizeWord, dayRead, newestStructure, agreement, focusedLean, TRIO } from "@/lib/trio";
import { CHART_BGS } from "@/lib/chart-bg";
import type { Structure } from "@/lib/potter/engine";
import { readFileSync } from "node:fs";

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

describe("Combined Potter hours", () => {
  it("offers 1 hr, 2 hr and 4 hr on the Potter chart, after the minute sizes", () => {
    expect([...TRIO.potter.choices]).toEqual([10, 15, 30, 60, 120, 240]);
    expect(cleanSizes({ potter: 60 }).potter).toBe(60);
    expect(cleanSizes({ potter: 240 }).potter).toBe(240);
    expect(sizeWord(60)).toBe("1 hr");
    expect(sizeWord(240)).toBe("4 hr");
  });
  it("closes 1-hour candles on the hour and 4-hour candles every fourth hour", () => {
    const at = (h: number, m: number) => Date.UTC(2026, 11, 15, h + 5, m, 0) / 1000;
    expect(candleClosesIn(at(10, 45), 60, true)).toBe(900);
    expect(candleClosesIn(at(10, 45), 240, true)).toBe(4500);
  });
  it("cuts 1-hour and 4-hour candles from the history, closed candles only", () => {
    const history = [...session(8, 94), ...session(9, 95), ...session(10, 96), ...session(11, 98), ...session(14, 100), ...session(15, 102, 660)];
    const now = history.at(-1)!.t + 300;
    for (const [m, sec] of [[60, 3600], [240, 14400]] as const) {
      const v = potterView("X", history.slice(-200), m, now, history);
      expect(v.bars.length).toBeGreaterThan(0);
      expect(v.bars.every((b) => b.end <= now && b.end - b.t <= sec)).toBe(true);
    }
  });
});

describe("Combined Potter live candle", () => {
  // The user's rule: on every candle size the newest candle moves with the price, not at its close.
  const history = [...session(8, 94), ...session(9, 95), ...session(10, 96), ...session(11, 98), ...session(14, 100), ...session(15, 102, 660)];
  const newest = history.at(-1)!, now = newest.t + 60;
  it.each([10, 15, 30, 60, 120, 240])("draws the open %i-minute candle at the newest price", (m) => {
    const v = potterView("X", history.slice(-200), m, now, history);
    expect(v.forming).not.toBeNull();
    expect(v.forming!.c).toBeCloseTo(newest.c);
    expect(v.forming!.end).toBeGreaterThan(now);
    expect(v.forming!.t).toBeGreaterThan(v.bars.at(-1)!.t);
  });
  it("keeps the box and the setup on closed candles only", () => {
    const v = potterView("X", history.slice(-200), 30, now, history);
    expect(v.bars.every((b) => b.end <= now)).toBe(true);
    expect(v.bars).not.toContain(v.forming);
  });
  it("has no open candle once the newest one has closed", () => {
    expect(potterView("X", history.slice(-200), 30, newest.t + 86400, history).forming).toBeNull();
  });
});

describe("Combined Potter box pick", () => {
  // `imp`: a clear one-way move sits in front of it (the playbook's empty space).
  const st = (kind: "BOX" | "RANGE", startI: number, lastContactI: number, imp = true) => ({ kind, startI, lastContactI, endI: lastContactI, impulse: imp ? {} : null }) as Structure;
  it("shows the newest box after a clear move instead of an old range price is still within reach of", () => {
    // SPY 2 hr, Dec 15: the engine held a Nov 23-25 range while boxes formed and broke on Dec 9 and Dec 11-14.
    const old = st("RANGE", 10, 30, false), mid = st("BOX", 120, 140), sameRange = st("RANGE", 160, 180), last = st("BOX", 160, 180);
    expect(newestStructure([old, mid, sameRange, last], old)).toBe(last);
  });
  it("prefers the box when a range has its last bounce on the same candle", () => {
    const range = st("RANGE", 50, 80), box = st("BOX", 55, 80);
    expect(newestStructure([box, range], null)).toBe(box);
  });
  it("shows today's box even when it formed inside a wide range the engine still holds", () => {
    // AMZN 1 hr, Dec 16: a Dec 9-11 range "ended" this morning, hiding the overnight box under the Dec 15 drop.
    const wide = st("RANGE", 100, 130, false), today = st("BOX", 213, 217);
    expect(newestStructure([wide, today], wide)).toBe(today);
  });
  it("never shows bounces with no clear move in front of them", () => {
    const pick = st("BOX", 100, 140), drift = st("RANGE", 150, 200, false);
    expect(newestStructure([pick, drift], pick)).toBeNull();
    expect(newestStructure([drift], null)).toBeNull();
  });
  it("keeps the engine's own box when nothing newer formed", () => {
    const older = st("BOX", 20, 60), pick = st("BOX", 100, 140);
    expect(newestStructure([older, pick], pick)).toBeNull();
  });
});

describe("Combined day read", () => {
  const levels = { PDH: 709.5, PDL: 697.33, PMH: 704.37, PML: 700.29 };
  it("gives the day's change and the side of yesterday's range price is on", () => {
    expect(dayRead({ price: 688.53, prevClose: 697.43, levels })).toMatchObject({ price: 688.53, pct: expect.closeTo(-1.276, 2), where: "below PDL 697.33" });
    expect(dayRead({ price: 712, prevClose: 700, levels })?.where).toBe("above PDH 709.50");
    expect(dayRead({ price: 700, prevClose: 700, levels })).toMatchObject({ pct: 0, where: "inside 697.33–709.50" });
  });
  it("names the next level each way and how far it is", () => {
    const r = dayRead({ price: 702, prevClose: 700, levels })!;
    expect(r.above).toMatchObject({ name: "PMH", p: 704.37, pct: expect.closeTo(0.3376, 3) });
    expect(r.below).toMatchObject({ name: "PML", p: 700.29 });
    expect(r.rangePos).toBeCloseTo((702 - 697.33) / (709.5 - 697.33), 6);
    // Under every level there is nothing below, and the nearest above is yesterday's low.
    const under = dayRead({ price: 688.53, prevClose: 697.43, levels })!;
    expect(under.below).toBeNull();
    expect(under.above?.name).toBe("PDL");
    expect(under.rangePos).toBeLessThan(0);
  });
  it("gives the side of the 13 EMA from the Focused chart's own line", () => {
    expect(dayRead({ price: 702, prevClose: 700, levels, emas: [[699, 701.5]] })?.ema13).toBe("above");
    expect(dayRead({ price: 702, prevClose: 700, levels, emas: [[699, 703]] })?.ema13).toBe("below");
    expect(dayRead({ price: 702, prevClose: 700, levels })?.ema13).toBeNull();
  });
  it("says nothing it does not know", () => {
    expect(dayRead({ price: null, prevClose: 700, levels })).toBeNull();
    expect(dayRead({ price: 700, prevClose: null, levels: { PDH: null, PDL: null, PMH: null, PML: null } })).toMatchObject({ price: 700, pct: null, where: "", rangePos: null, above: null, below: null });
  });
});

describe("Chart backgrounds", () => {
  it("are the same choices on Combined and on the Focused page", () => {
    const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
    const block = html.slice(html.indexOf("/*CHART_BG_START*/"), html.indexOf("/*CHART_BG_END*/"));
    const theirs = new Function(`${block}; return CHART_BGS;`)() as { id: string; name: string; bg: string; dark?: boolean }[];
    expect(theirs.map((c) => ({ id: c.id, name: c.name, bg: c.bg, dark: !!c.dark }))).toEqual(CHART_BGS.map((c) => ({ ...c })));
  });
});

describe("do the charts agree", () => {
  const lv = { PDH: 256.49, PDL: 250.69 };
  it("Focused leans only beyond yesterday's range", () => {
    expect(focusedLean(257, lv)).toBe("long");
    expect(focusedLean(250.5, lv)).toBe("short");
    expect(focusedLean(252, lv)).toBeNull();
    expect(focusedLean(null, lv)).toBeNull();
  });
  it("words the count of leans across the open charts", () => {
    const c = (f: "long" | "short" | null, e: "long" | "short" | null, p: "long" | "short" | null) => agreement([{ name: "Focused", lean: f }, { name: "EllyD", lean: e }, { name: "Potter", lean: p }]);
    expect(c("long", "long", "long")).toEqual({ tone: "long", text: "All 3 long" });
    expect(c("short", "short", "short")).toEqual({ tone: "short", text: "All 3 short" });
    expect(c(null, null, "long")).toEqual({ tone: "long", text: "Potter long · 2 waiting" });
    expect(c("short", null, "long")).toEqual({ tone: "split", text: "Split · Potter long · Focused short" });
    expect(c(null, null, null)).toEqual({ tone: "none", text: "No chart leans yet" });
    expect(agreement([{ name: "Potter", lean: "short" }])).toEqual({ tone: "short", text: "Potter short" });
  });
});

describe("Combined Potter intraday box", () => {
  // AMZN 1-hour candles, Dec 14 06:00 to Dec 16 09:00 ET (open, high, low, close): a clean drop on Dec 15,
  // nine tight candles overnight, then the break down at the Dec 16 open.
  const bars = ([[253.33,254.13,253.10,253.76],[253.79,254.00,252.62,253.35],[253.33,253.99,252.72,253.46],[253.41,256.24,250.74,255.73],[255.76,256.49,254.10,254.28],[254.30,255.52,253.29,253.41],[253.38,253.76,250.69,251.85],[251.89,254.69,251.69,254.13],[254.13,255.88,253.72,254.05],[254.05,254.45,253.09,253.26],[253.28,254.00,252.30,253.95],[253.69,253.90,253.11,253.27],[253.48,254.50,253.27,254.45],[254.52,254.70,254.33,254.69],[254.55,254.55,253.67,253.89],[253.96,254.59,253.82,254.47],[254.31,257.69,254.25,257.09],[257.15,258.15,256.99,258.00],[258.11,259.52,255.35,255.58],[255.62,256.36,253.53,253.79],[253.77,255.65,253.74,254.41],[254.42,254.61,253.37,253.76],[253.73,255.20,253.26,253.33],[253.31,254.80,252.60,253.78],[253.76,254.36,250.82,250.86],[250.84,251.74,250.60,251.49],[251.43,251.49,250.82,250.98],[251.40,251.73,250.02,250.02],[251.72,252.43,251.50,252.06],[251.93,252.00,250.90,251.20],[251.09,251.68,251.03,251.04],[251.35,252.60,250.90,251.91],[251.90,252.40,251.00,251.56],[251.41,251.55,246.02,246.13]] as const).map(([o, h, l, c], i) => ({ t: i * 3600, o, h, l, c }));
  const overnight = (cfg = POTTER_CONFIG) => findStructures(bars, cfg).find((s) => s.kind === "BOX" && s.startI >= 26);
  it("boxes the consolidation after the clean move, counted from the move's end to the break", () => {
    const box = overnight();
    expect(box).toBeDefined();
    expect(box!.floor).toBeCloseTo(250.02);
    expect(box!.top).toBeCloseTo(252.06);
    expect(box!.impulse?.dir).toBe(-1);
    expect(box!.brokeDir).toBe(-1);
  });
  it("is the Potter page's rule too; first bounce to last alone is too short for this box", () => {
    expect(POTTER_CONFIG.spanFromImpulse).toBe(true);
    expect(overnight({ ...POTTER_CONFIG, spanFromImpulse: false })).toBeUndefined();
  });
});
