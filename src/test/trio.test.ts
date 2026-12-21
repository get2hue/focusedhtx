import { findStructures, latestConsolidation } from "@/lib/potter/engine";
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
    expect(cleanSizes({ focused: 30, elly: 60, potter: 45 })).toEqual({ focused: 30, elly: 60, potter: 45 });
  });
  it("offers 2 hr on Potter only", () => {
    expect(cleanSizes({ focused: 120, elly: 120, potter: 120 })).toEqual({ focused: 15, elly: 10, potter: 120 });
    expect(sizeWord(120)).toBe("2 hr");
  });
  it("can put all three charts on 10 or 15 minutes", () => {
    expect(SHARED_SIZES).toEqual([10, 15, 30, 60]);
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
    expect([...TRIO.potter.choices]).toEqual([10, 15, 30, 45, 60, 120, 240]);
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
  it.each([10, 15, 30, 45, 60, 120, 240])("draws the open %i-minute candle at the newest price", (m) => {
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

describe("Potter most recent consolidation", () => {
  // QQQ 2-hour candles, Dec 8 16:00 to Dec 16 08:00 ET (open, high, low, close): the chart showed a Dec 8 box
  // a week back while price had made a clean drop on Dec 14 and was consolidating under it.
  const bars = ([[649.73,649.73,648.59,649.04],[649.01,649.01,645.52,646.47],[644.60,644.77,642.38,644.18],[643.95,647.11,642.76,645.69],[645.89,653.97,645.65,653.41],[653.40,655.39,650.05,650.14],[650.14,652.14,649.84,651.85],[651.73,654.04,641.40,653.81],[653.86,658.26,652.48,657.10],[657.06,657.92,654.99,656.80],[645.65,647.87,645.00,647.84],[647.72,651.07,646.81,648.60],[648.32,657.43,644.07,654.97],[655.02,655.08,639.07,640.38],[640.25,641.89,633.74,635.14],[635.12,636.84,631.67,632.42],[632.38,633.15,629.88,630.19],[630.21,632.61,628.11,628.51],[625.28,635.29,624.72,633.65],[633.81,637.37,633.32,634.15],[634.01,636.58,631.78,632.34],[632.37,645.28,631.67,642.54],[642.51,644.34,641.37,643.05],[643.00,643.02,638.98,640.41],[640.36,641.94,639.45,641.85],[641.85,642.50,640.93,640.98],[642.89,644.30,638.76,640.35],[640.26,642.62,640.25,641.78],[641.35,650.15,639.85,647.01],[647.00,649.60,638.46,639.69],[639.68,640.55,634.33,638.54],[638.57,639.17,631.76,631.76],[631.80,635.24,630.49,633.35],[633.74,635.95,633.25,635.29],[636.60,637.20,634.40,635.38],[635.40,639.19,634.85,638.46],[638.29,640.03,633.45,633.74],[633.69,636.08,630.63,634.14],[634.19,636.05,629.68,630.28],[630.29,634.33,626.34,626.34],[626.38,628.20,626.33,627.60],[627.71,629.46,625.02,625.17],[633.62,634.56,631.48,632.01],[631.87,635.96,631.47,635.51],[635.43,636.45,630.62,631.39]] as const).map(([o, h, l, c], i) => ({ t: i * 7200, o, h, l, c }));
  it("boxes the candles after the newest clean move on their outermost bodies", () => {
    const box = latestConsolidation(bars);
    expect(box).not.toBeNull();
    expect(box!.impulse?.dir).toBe(-1);
    expect(box!.impulse?.from).toBeCloseTo(647.0);
    // The move's last candle was traded back over by the candles after it, so it belongs to the box.
    expect(box!.startI).toBe(31);
    expect(box!.top).toBeCloseTo(638.57);
    expect(box!.floor).toBeCloseTo(625.17);
    expect(box!.phase).toBe("in");
    expect(box!.endI).toBe(bars.length - 1);
  });
  // SPY 30-minute candles, Dec 18 06:30 to Dec 21 12:30 ET (open, high, low, close), with the user's own box
  // on the same chart: top 732.2, floor 724.52, empty space down to 715.94 with 720.27 half way.
  const spy = ([[714.84,715.76,714.84,715.76],[715.66,716.04,715.25,715.93],[716.00,716.00,714.75,714.81],[714.86,714.98,714.28,714.50],[714.52,715.39,714.02,715.36],[715.36,715.45,714.80,715.14],[716.97,719.65,714.69,718.10],[718.09,721.65,717.18,721.60],[721.65,724.74,720.29,724.60],[724.60,726.28,724.45,726.12],[726.12,728.03,725.96,727.34],[727.34,728.45,726.96,727.98],[727.97,728.10,725.01,725.70],[725.69,726.47,725.43,726.24],[726.23,726.87,725.63,726.80],[726.81,726.93,725.60,726.14],[726.16,727.37,725.80,727.37],[727.36,727.49,726.00,726.56],[726.59,727.45,725.70,727.31],[727.31,727.76,726.83,727.15],[727.14,727.32,727.04,727.30],[727.21,727.69,727.00,727.04],[727.03,727.39,726.80,727.35],[727.39,727.60,727.15,727.50],[727.50,728.54,727.50,728.20],[729.75,730.33,729.75,729.94],[729.83,730.57,729.79,730.29],[730.22,730.75,729.95,730.74],[730.67,730.85,730.20,730.26],[730.31,730.56,730.08,730.45],[730.52,731.55,730.46,731.52],[731.42,731.52,730.39,730.99],[730.93,731.08,730.62,730.87],[730.95,731.75,730.82,730.82],[730.88,731.40,730.55,730.81],[730.93,731.23,730.73,731.05],[731.34,733.45,729.24,729.59],[729.58,731.10,728.71,730.60],[730.64,733.10,730.16,732.24],[732.27,732.81,730.26,730.73],[730.75,730.85,728.92,729.26],[729.25,729.72,728.35,729.29],[729.27,731.20,729.27,731.11]] as const).map(([o, h, l, c], i) => ({ t: i * 1800, o, h, l, c }));
  it("boxes the whole consolidation after the big move, not the small drift inside it (the user's SPY 30m box)", () => {
    const lead = Array.from({ length: 30 }, (_, i) => ({ t: (i - 30) * 1800, o: 715 + (i % 2 ? 0.4 : -0.4), h: 715.8, l: 714.2, c: 715 + (i % 2 ? -0.4 : 0.4) }));
    const box = latestConsolidation([...lead, ...spy]);
    expect(box?.kind).toBe("BOX");
    expect(Math.abs(box!.top - 732.2)).toBeLessThan(0.15);
    expect(Math.abs(box!.floor - 724.52)).toBeLessThan(0.15);
    expect(box!.impulse?.dir).toBe(1);
    expect(Math.abs(box!.impulse!.from - 715.94)).toBeLessThan(0.15);
    expect(Math.abs((box!.floor + box!.impulse!.from) / 2 - 720.27)).toBeLessThan(0.15);
    expect(box!.phase).toBe("in");
    expect(box!.topTouches).toBeGreaterThanOrEqual(2);
    expect(box!.floorTouches).toBeGreaterThanOrEqual(2);
  });
  it("ends that box on a close out through the wall facing the empty space", () => {
    const lead = Array.from({ length: 30 }, (_, i) => ({ t: (i - 30) * 1800, o: 715 + (i % 2 ? 0.4 : -0.4), h: 715.8, l: 714.2, c: 715 + (i % 2 ? -0.4 : 0.4) }));
    const box = latestConsolidation([...lead, ...spy, { t: spy.length * 1800, o: 731.1, h: 731.2, l: 723.2, c: 723.4 }]);
    expect(box!.floor).toBeCloseTo(724.6);
    expect(box!.phase).toBe("out");
    expect(box!.brokeDir).toBe(-1);
  });
  it("reads a gap between two candles as a clean move", () => {
    const flat = (p: number, i: number) => ({ t: i * 600, o: p + (i % 2 ? 0.2 : -0.2), h: p + 0.4, l: p - 0.4, c: p + (i % 2 ? -0.2 : 0.2) });
    const gapped = [...Array.from({ length: 30 }, (_, i) => flat(100, i)), ...Array.from({ length: 10 }, (_, i) => flat(106, 30 + i))];
    const box = latestConsolidation(gapped);
    expect(box?.startI).toBe(30);
    expect(box?.impulse?.dir).toBe(1);
    expect(box!.floor).toBeGreaterThan(105);
  });
  it("finds nothing when price never made a clean move", () => {
    const flat = Array.from({ length: 60 }, (_, i) => ({ t: i * 600, o: 100 + (i % 2 ? 0.2 : -0.2), h: 100.4, l: 99.6, c: 100 + (i % 2 ? -0.2 : 0.2) }));
    expect(latestConsolidation(flat)).toBeNull();
  });
});

describe("Combined break bars", () => {
  it("fills toward the level price is nearer and shares the eight segments", async () => {
    const { breakMeter } = await import("@/lib/trio");
    // Three quarters of the way from yesterday's low (100) to its high (108): 6 toward the high, 2 toward the low.
    expect(breakMeter(106, 108, 100)).toMatchObject({ up: 6, down: 2, upBroken: false, downBroken: false });
    expect(breakMeter(104, 108, 100)).toMatchObject({ up: 4, down: 4 });
  });
  it("shows a full, marked bar only once price is through the level", async () => {
    const { breakMeter } = await import("@/lib/trio");
    expect(breakMeter(108.01, 108, 100)).toMatchObject({ up: 8, down: 0, upBroken: true, upPct: 0 });
    expect(breakMeter(99.9, 108, 100)).toMatchObject({ up: 0, down: 8, downBroken: true });
    // Right under the high is not a break: the bar stops one short.
    expect(breakMeter(107.99, 108, 100)).toMatchObject({ up: 7, upBroken: false });
    expect(breakMeter(104, null, 100)).toBeNull();
  });
});


describe("Combined added candle sizes", () => {
  it.each([30, 60])("Focused and EllyD draw %i-minute candles from the opening bell without premarket", (minutes) => {
    const regular = session(15, 102).filter((b) => et(b.t).min >= 570 && et(b.t).min < 960);
    const f = focusedView([...session(14, 100), ...session(15, 102)], [], minutes);
    const e = ellyView("X", [...session(14, 100), ...session(15, 102)], [], minutes);
    expect(f.bars[0]!.t).toBe(regular[0]!.t);
    expect(e.bars[0]!.t).toBe(regular[0]!.t);
    expect(f.bars[0]!.o).toBe(regular[0]!.o);
    expect(f.bars).toHaveLength(Math.ceil(390 / minutes));
    expect(e.bars).toHaveLength(Math.ceil(390 / minutes));
    expect(e.a.alerts).toEqual(ellyView("X", [...session(14, 100), ...session(15, 102)], [], 10).a.alerts);
  });
  it("keeps the new larger session candles live", () => {
    for (const minutes of [30, 60]) {
      expect(focusedView(feed, [], minutes).bars.at(-1)!.c).toBe(feed.at(-1)!.c);
      expect(ellyView("X", feed, [], minutes).bars.at(-1)!.c).toBe(feed.at(-1)!.c);
    }
  });
  it("cuts Potter 45-minute candles on the New York clock with the same countdown", () => {
    const all = potterBars(session(15, 102), 45);
    expect(all.every((b) => et(b.t).min % 45 === 0 && b.end - b.t === 2700)).toBe(true);
    const now = Date.UTC(2026, 11, 15, 15, 7, 30) / 1000;
    const forming = potterView("X", session(15, 102, 610), 45, now).forming!;
    expect(forming.end - now).toBe(candleClosesIn(now, 45, true));
  });
  it("counts larger session candles from 09:30 and caps the last candle at the close", () => {
    const at = (h: number, m: number) => Date.UTC(2026, 11, 15, h + 5, m) / 1000;
    expect(candleClosesIn(at(10, 7), 60)).toBe(23 * 60);
    expect(candleClosesIn(at(15, 45), 60)).toBe(15 * 60);
  });
});
