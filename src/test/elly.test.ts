import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/elly/config";
import { analyze, dayStatus, threeMinTaps, type Alert, type EBar } from "@/lib/elly/engine";

// Replay fixtures: synthetic 5-minute bars for Wed 14 Jan 2026 (New York is UTC-5), walked one step at a time.
const at = (day: number, hh: number, mm: number) => Date.UTC(2026, 0, day, hh + 5, mm) / 1000;
type Step = number | { c: number; h?: number; l?: number };
function bars(start: number, steps: Step[], from: number, stepSec = 300): EBar[] {
  let prev = from;
  return steps.map((st, i) => {
    const c = typeof st === "number" ? st : st.c, o = prev;
    prev = c;
    return { t: start + i * stepSec, o, c, h: (typeof st === "object" && st.h) || Math.max(o, c) + 0.01, l: (typeof st === "object" && st.l) || Math.min(o, c) - 0.01, v: 1000 };
  });
}
const flat = (n: number, p: number): Step[] => Array.from({ length: n }, () => p);
// Yesterday: PDH 100.40, PDL 99.00. The two days before are mixed, so the Rule of Threes is quiet.
const DAILY: EBar[] = [
  { t: at(9, 9, 30), o: 99, c: 100, h: 100.5, l: 98.8 },
  { t: at(12, 9, 30), o: 100, c: 99.5, h: 100.2, l: 99.1 },
  { t: at(13, 9, 30), o: 99.5, c: 100, h: 100.4, l: 99 },
];
const YESTERDAY = bars(at(13, 9, 30), flat(78, 100), 100);
// Premarket: PMH 100.50, PML 99.60.
const PREMARKET = bars(at(14, 8, 0), [{ c: 100.2, h: 100.5 }, { c: 100, l: 99.6 }, ...flat(16, 100.1)], 100);
// The replay runs with every extra filter switched on; the page starts with the core rules only.
const S: Settings = { ...DEFAULT_SETTINGS, emaMaxDistPct: 1, threeMinute: true, gates: { threeTrade: true, dailyLoss: true, giveBack: true, ruleOfThrees: true, indexSanity: true, riskReward: true, afternoonEmaBan: true } };
const day = (regular: Step[], open = 100.1) => [...YESTERDAY, ...PREMARKET, ...bars(at(14, 9, 30), regular, open)];
const run = (regular: Step[], settings: Settings = S, extra: Partial<Parameters<typeof analyze>[0]> = {}) => analyze({ symbol: "TEST", fiveMin: day(regular), daily: DAILY, settings, ...extra });
const triggers = (alerts: Alert[]) => alerts.filter((a) => a.kind === "TRIGGER");

// 09:30 middle, 09:40–09:50 candle closes above PMH and PDH (the break), a run up, then a pullback to the 8 EMA.
const BREAK_UP: Step[] = [100.2, 100.3, 100.7, 100.9, 101.1, 101.3, 101.5, 101.7];
const PULLBACK: Step[] = [101.5, 101.3, 101.1, 100.95, 101.05, 101.3, 101.6, 101.9, 102.1, 102.3, 102.2, 101.6, 101.2, 101.0];

const BASE = [...BREAK_UP, ...PULLBACK];
// Yesterday's high is under today's open: an outside day by the gap, but PDH itself is never broken in session.
const DAILY_GAP: EBar[] = [...DAILY.slice(0, 2), { t: at(13, 9, 30), o: 99.5, c: 99.9, h: 100, l: 98.8 }];
// Yesterday's range swallows today: an inside day.
const DAILY_WIDE: EBar[] = [...DAILY.slice(0, 2), { t: at(13, 9, 30), o: 99.5, c: 100, h: 103, l: 97 }];

describe("EllyD replay: the base day", () => {
  it("fires one calls entry on the pullback and manages it", () => {
    const r = run(BASE);
    const t = triggers(r.alerts);
    expect(t).toHaveLength(1);
    expect(t[0]!.plan).toMatchObject({ dir: "LONG", trigger: "E" });
    expect(t[0]!.plan!.stop).toBeLessThan(t[0]!.plan!.entry);
    expect(r.alerts.map((a) => a.kind)).toContain("TARGET1");
  });
});

describe("EllyD replay: a pullback that turns just above the 8 EMA", () => {
  // The run up, then a dip whose low stops short of the line, then higher lows (QQQ, Dec 17: called two hours late).
  const dipTo = (dip: number): Step[] => [...BREAK_UP, 101.9, 102.0, 101.8, 101.6, dip, dip + 0.1, dip + 0.25, dip + 0.4, 102.3, 102.5];
  it("fires on the first higher low once the wick came within the pullback zone, without touching the line", () => {
    const r = run(dipTo(101.4), DEFAULT_SETTINGS), t = triggers(r.alerts);
    expect(t).toHaveLength(1);
    expect(t[0]!.plan).toMatchObject({ dir: "LONG", trigger: "E", entry: 101.65 });
    // No candle up to the entry touched the 8 EMA.
    const upTo = r.candles.filter((c) => c.t <= t[0]!.t && c.t >= at(14, 10, 0));
    expect(Math.min(...upTo.map((c) => c.l - c.e8))).toBeGreaterThan(0.1);
  });
  it("gives no entry while the dip stays further from the line than the zone", () => {
    expect(triggers(run(dipTo(101.45), DEFAULT_SETTINGS).alerts)).toHaveLength(0);
  });
});

describe("EllyD replay rules", () => {
  it("1. never alerts between PMH and PML", () => {
    // A whole day chopping inside the premarket range, crossing the 8 EMA again and again.
    const chop: Step[] = Array.from({ length: 60 }, (_, i) => 100 + 0.25 * Math.sin(i / 2));
    expect(triggers(run(chop).alerts)).toHaveLength(0);
    // A break that falls back into the middle and taps the 8 EMA there.
    const back = run([...BREAK_UP, 101.2, 100.8, 100.45, 100.3, 100.4, 100.45, 100.35, 100.45]);
    expect(triggers(back.alerts)).toHaveLength(0);
    expect(back.reason).toMatch(/middle/);
    for (const a of triggers(run(BASE).alerts)) expect(a.plan!.entry).toBeGreaterThan(100.5);
  });

  it("2. never alerts on an inside day", () => {
    const either: Settings = { ...S, levelSet: "EITHER" };
    const insideDay = run(BASE, either, { daily: DAILY_WIDE });
    expect(triggers(insideDay.alerts)).toHaveLength(0);
    expect(insideDay.dayType).toBe("INSIDE");
    // Same candles on an outside day do fire.
    expect(triggers(run(BASE, either).alerts).length).toBeGreaterThan(0);
  });

  it("3. never alerts on the break candle itself", () => {
    // The 09:40 candle breaks out, dips straight back to the level and recovers before it closes.
    const dip: Step[] = [100.2, 100.3, 100.9, { c: 100.9, l: 100.52 }];
    expect(triggers(run(dip).alerts)).toHaveLength(0);
    const breakCandleEnd = at(14, 9, 50);
    for (const a of triggers(run(BASE).alerts)) expect(a.t).toBeGreaterThanOrEqual(breakCandleEnd);
  });

  it("4. never fires an EMA entry without a level break first", () => {
    // Gap over every level: the same run and pullback, but nothing was broken in the session.
    const gap = analyze({ symbol: "TEST", fiveMin: [...YESTERDAY, ...PREMARKET, ...bars(at(14, 9, 30), BASE.slice(3), 100.7)], daily: DAILY, settings: S });
    expect(triggers(gap.alerts)).toHaveLength(0);
    expect(triggers(run(BASE).alerts).some((a) => a.plan!.trigger === "E")).toBe(true);
  });

  it("5. keeps the runner through a single wick under the 8 EMA and exits after 5 minutes below it", () => {
    const upTo = [...BREAK_UP, ...PULLBACK.slice(0, 11)];
    const wick = run([...upTo, { c: 102.15, l: 101.45 }]);
    expect(wick.alerts.map((a) => a.kind)).not.toContain("RUNNER_EXIT");
    expect(wick.state).toBe("TRIGGERED");
    const below = run([...upTo, { c: 102.15, l: 101.45 }, { c: 101.35, h: 101.38, l: 101.33 }]);
    expect(below.alerts.map((a) => a.kind)).toContain("RUNNER_EXIT");
  });

  it("6. account lockouts stop every alert", () => {
    const g = S.gates;
    expect(dayStatus([{ symbol: "A", pnl: -50, t: 1 }, { symbol: "B", pnl: -50, t: 2 }], 5000, g)).toMatchObject({ done: true, doneAt: 2 });
    expect(dayStatus([{ symbol: "A", pnl: -50, t: 1 }, { symbol: "B", pnl: 80, t: 2 }], 5000, g).done).toBe(true);
    expect(dayStatus([{ symbol: "A", pnl: 50, t: 1 }, { symbol: "B", pnl: 80, t: 2 }, { symbol: "C", pnl: -20, t: 3 }], 5000, g).done).toBe(true);
    expect(dayStatus([{ symbol: "A", pnl: 50, t: 1 }, { symbol: "B", pnl: 80, t: 2 }], 5000, g).done).toBe(false);
    // −5% of a $5,000 account is −$250.
    expect(dayStatus([{ symbol: "A", pnl: -250, t: 1 }], 5000, g).reason).toMatch(/Daily loss/);
    expect(dayStatus([{ symbol: "A", pnl: -249, t: 1 }], 5000, g).done).toBe(false);
    // Give-back: peak $300, now $170 — more than 40% given back and still green.
    const giveBack = dayStatus([{ symbol: "A", pnl: 300, t: 1 }, { symbol: "B", pnl: -130, t: 2 }], 5000, { ...g, threeTrade: false });
    expect(giveBack.reason).toMatch(/Give-Back/);
    expect(dayStatus([{ symbol: "A", pnl: 300, t: 1 }, { symbol: "B", pnl: -110, t: 2 }], 5000, { ...g, threeTrade: false }).done).toBe(false);
    // Two losses on one ticker finish that ticker.
    expect(dayStatus([{ symbol: "A", pnl: -10, t: 1 }, { symbol: "B", pnl: 30, t: 2 }, { symbol: "A", pnl: -10, t: 3 }], 5000, { ...g, threeTrade: false }).symbolDoneAt).toEqual({ A: 3 });

    const locked = run(BASE, S, { doneAt: at(14, 9, 45) });
    expect(triggers(locked.alerts)).toHaveLength(0);
    expect(locked.alerts.every((a) => a.t < at(14, 9, 45))).toBe(true);
    expect(locked.state).toBe("DONE");
  });

  it("7. PD_ONLY ignores the premarket levels", () => {
    // Only PMH breaks in session (PDH was gapped over).
    expect(triggers(run(BASE, { ...S, levelSet: "EITHER" }, { daily: DAILY_GAP }).alerts).length).toBeGreaterThan(0);
    const pdOnly = run(BASE, { ...S, levelSet: "PD_ONLY" }, { daily: DAILY_GAP });
    expect(triggers(pdOnly.alerts)).toHaveLength(0);
    expect(pdOnly.alerts.filter((a) => a.kind !== "STATE")).toHaveLength(0);
  });

  it("8. the 3-minute trigger ignores wick-only breaks", () => {
    const level = (n: string) => (n === "PMH" ? 100.5 : n === "PDH" ? 100.4 : n === "PML" ? 99.6 : 99);
    const pre = bars(at(14, 9, 0), flat(30, 100.2), 100.2, 60);
    // Wicks poke above PMH/PDH but every 3-minute body closes back under 100.40.
    const wicks = bars(at(14, 9, 30), Array.from({ length: 40 }, (_, i) => (i % 3 === 1 ? { c: 100.3, h: 100.9 } : 100.3)), 100.2, 60);
    expect(threeMinTaps([...pre, ...wicks], level, "2026-01-14")).toHaveLength(0);
    // A body close through the level, a run, then a dip to the 3m 8 EMA.
    const body = bars(at(14, 9, 30), [100.3, 100.5, 100.8, 100.9, 101, 101.1, 101.2, 101.3, 101.4, 101.2, 101, 100.85, { c: 100.8, l: 100.7 }, 100.9, 101], 100.2, 60);
    const taps = threeMinTaps([...pre, ...body], level, "2026-01-14");
    expect(taps).toHaveLength(1);
    expect(taps[0]).toMatchObject({ s: 1 });
  });
});

describe("EllyD: both levels need a finished 10-minute close", () => {
  // Calls: the premarket high 100.50 breaks on a 10-minute close; yesterday's high 101.00 is only poked by the newest price.
  const DAILY_HIGH: EBar[] = [...DAILY.slice(0, 2), { t: at(13, 9, 30), o: 99.5, c: 100, h: 101, l: 99 }];
  it("a price poking past yesterday's high is not a break: no state, no entry until a 10-minute candle closes beyond it", () => {
    // 09:40 candle closes 100.70 (above PMH, under PDH). 09:50 candle: first bar 101.20 (past PDH, candle not finished), then back to 100.90.
    const poke = analyze({ symbol: "TEST", fiveMin: day([100.2, 100.3, 100.6, 100.7, 101.2]), daily: DAILY_HIGH, settings: DEFAULT_SETTINGS });
    expect(poke.state).toBe("CHOP");
    expect(poke.dir).toBeNull();
    const failed = analyze({ symbol: "TEST", fiveMin: day([100.2, 100.3, 100.6, 100.7, 101.2, 100.9, 101.1, 100.95, 101.15, 100.9]), daily: DAILY_HIGH, settings: DEFAULT_SETTINGS });
    expect(triggers(failed.alerts)).toHaveLength(0);
  });
  it("opens once the 10-minute candle has closed beyond yesterday's high too", () => {
    const r = analyze({ symbol: "TEST", fiveMin: day([100.2, 100.3, 100.6, 100.7, 101.2, 101.3, 101.4]), daily: DAILY_HIGH, settings: DEFAULT_SETTINGS });
    expect(r.dir).toBe("LONG");
    expect(r.state).not.toBe("CHOP");
  });
  it("a gap over yesterday's high that never trades back still counts", () => {
    const r = run([100.2, 100.3, 100.7, 100.9, 101.1], DEFAULT_SETTINGS, { daily: DAILY_GAP });
    expect(r.dir).toBe("LONG");
  });
});

describe("EllyD chart lines", () => {
  it("gives every session candle the 8 EMA, the 21 EMA and the session's VWAP", () => {
    const r = run(BASE);
    expect(r.candles.length).toBeGreaterThan(5);
    for (const c of r.candles) { expect(Number.isFinite(c.e8)).toBe(true); expect(Number.isFinite(c.e21)).toBe(true); }
    // Every bar trades 1000 shares, so VWAP is the plain average of the typical prices so far: it sits inside the day's range.
    const lastC = r.candles[r.candles.length - 1]!;
    expect(lastC.vwap).toBeGreaterThan(r.lod!);
    expect(lastC.vwap).toBeLessThan(r.hod!);
    expect(r.vwap).toBe(lastC.vwap);
    // The slower line trails the faster one in an up move.
    const top = r.candles[10]!;
    expect(top.e21).toBeLessThan(top.e8);
  });
});

describe("EllyD plan details", () => {
  it("starts with the core rules only: the extra filters are off", () => {
    expect(DEFAULT_SETTINGS.gates).toMatchObject({ ruleOfThrees: false, indexSanity: false, riskReward: false, afternoonEmaBan: false });
    expect(DEFAULT_SETTINGS.threeMinute).toBe(false);
  });

  it("blocks calls after three green days", () => {
    const green: EBar[] = [9, 12, 13].map((d, i) => ({ t: at(d, 9, 30), o: 99 + i * 0.2, c: 99.6 + i * 0.2, h: 100.4, l: 98.9 - i * 0.3 }));
    const r = run(BASE, S, { daily: green });
    expect(triggers(r.alerts)).toHaveLength(0);
    expect(triggers(run(BASE, { ...S, gates: { ...S.gates, ruleOfThrees: false } }, { daily: green }).alerts).length).toBeGreaterThan(0);
  });

  it("blocks calls while SPY and QQQ are both under their 8 EMA", () => {
    const against = [{ t: 0, side: -1 }];
    expect(triggers(run(BASE, S, { index: { spy: against, qqq: against } }).alerts)).toHaveLength(0);
    const withIt = [{ t: 0, side: 1 }];
    const r = run(BASE, S, { index: { spy: withIt, qqq: withIt } });
    expect(triggers(r.alerts)[0]!.plan).toMatchObject({ aPlus: true, size: "Full size" });
  });
});


describe("EllyD after a stop-out", () => {
  it("does not re-enter on the 10-minute candle that took the stop", () => {
    // Break over PMH 100.50, level retest entry at 10:05 (stop 100.50), stopped at 10:10, and a bounce
    // back over the level five minutes later inside the same 10-minute candle.
    const steps: Step[] = [100.2, 100.3, { c: 100.7, l: 100.55 }, { c: 100.9, l: 100.69 }, 100.8, { c: 100.75, l: 100.5 }, { c: 100.6, l: 100.52 }, { c: 100.7, l: 100.6 }, { c: 100.55, l: 100.48 }, { c: 100.7, l: 100.56 }];
    const r = run(steps, DEFAULT_SETTINGS);
    expect(r.alerts.map((a) => a.kind)).toContain("STOPPED");
    expect(r.stopOuts).toBe(1);
    expect(triggers(r.alerts)).toHaveLength(1);
    expect(r.state).not.toBe("TRIGGERED");
  });
});
