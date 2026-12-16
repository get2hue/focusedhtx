import { describe, expect, it } from "vitest";
import { entryRule, nextClose, ranPast, rankUpcoming, tradeBrief } from "@/lib/matty/brief";
import type { Signal } from "@/lib/matty/engine";
import { MATTY_CONFIG } from "@/lib/matty/config";

const puts = (status: "TRIGGERED" | "READY" | "WATCH" = "TRIGGERED") => ({ setup: "Box" as const, status, side: "Puts" as const, trigger: 100, stop: 100, t1: 90, premiumStop: MATTY_CONFIG.premiumStopSwing });

describe("Matty trade brief", () => {
  it("calls a fired trade early, moving or late by how much of the way to Target 1 is done", () => {
    // Puts from 100 to a target at 90: 99 is a tenth of the way, 95 half, 92 four fifths.
    expect(tradeBrief(puts(), 99).urgency).toBe("NOW");
    expect(tradeBrief(puts(), 95).urgency).toBe("MOVING");
    expect(tradeBrief(puts(), 92).urgency).toBe("LATE");
    expect(tradeBrief(puts(), 95).progress).toBeCloseTo(0.5, 6);
    expect(tradeBrief(puts(), 95).sincePct).toBeCloseTo(5, 6);
  });
  it("warns when price is back through the stop level", () => {
    const b = tradeBrief(puts(), 101);
    expect(b.urgency).toBe("STOP");
    expect(b.toStopPct).toBeLessThan(0);
  });
  it("mirrors for Calls", () => {
    const calls = { ...puts(), side: "Calls" as const, t1: 110 };
    expect(tradeBrief(calls, 101).urgency).toBe("NOW");
    expect(tradeBrief(calls, 108).urgency).toBe("LATE");
    expect(tradeBrief(calls, 99).urgency).toBe("STOP");
  });
  it("never calls a Ready or Watch setup an entry", () => {
    expect(tradeBrief(puts("READY"), 100.2).urgency).toBe("READY");
    expect(tradeBrief(puts("WATCH"), 104).urgency).toBe("WATCH");
    expect(tradeBrief(puts("READY"), 100.2).sincePct).toBeNull();
  });
  it("reads swing or day trade from the premium stop the playbook gives it", () => {
    expect(tradeBrief(puts(), 99).horizon).toBe("Swing trade");
    expect(tradeBrief({ ...puts(), premiumStop: MATTY_CONFIG.premiumStopDay }, 99).horizon).toBe("Day trade");
  });
});

describe("Matty heads-up before the entry", () => {
  const sig = (over: Partial<Signal>): Signal => ({ ticker: "T", setup: "Box", tf: "1H", status: "READY", side: "Calls", zoneLow: 90, zoneHigh: 100, touches: 3, trigger: 100, stop: 100, premiumStop: "-25%", t1: 110, t2: null, thin: false, flow: "Unavailable", reason: "", detail: "", risk: 0, bars: [], chartTf: "1H", confirmTf: "1H", ...over });
  it("words a Ready setup already through its level as breaking, and names the close that makes the entry", () => {
    expect(tradeBrief(sig({}), 99.8).word).toBe("Get ready");
    expect(tradeBrief(sig({}), 100.6).word).toBe("Breaking now");
    expect(entryRule(sig({}))).toBe("a 1H candle closes above 100.00");
    expect(entryRule(sig({ setup: "Gap Fill", side: "Puts", confirmTf: "15m", trigger: 50 }))).toBe("a 15m candle closes below 50.00");
    expect(entryRule(sig({ setup: "Blind Man", confirmTf: "5m" }))).toBe("a 5m candle closes back above 100.00");
  });
  it("gives the next confirming close in the regular session and none while the market is shut", () => {
    const et = (h: number, m: number, day = 1) => Date.UTC(2026, 5, day, h + 4, m) / 1000; // June 2026: New York is UTC-4; the 1st is a Monday
    expect(nextClose("1H", et(10, 5))).toBe(et(10, 30));
    expect(nextClose("1H", et(15, 45))).toBe(et(16, 0));
    expect(nextClose("15m", et(10, 15))).toBe(et(10, 30));
    expect(nextClose("5m", et(9, 31))).toBe(et(9, 35));
    expect(nextClose("4H", et(11, 0))).toBe(et(13, 30));
    expect(nextClose("D", et(11, 0))).toBe(et(16, 0));
    expect(nextClose("W", et(11, 0))).toBe(et(16, 0, 5));
    expect(nextClose("1H", et(8, 0))).toBeNull();
    expect(nextClose("1H", et(11, 0, 6))).toBeNull();
  });
  it("ranks only Ready setups, the one nearest its entry price first, and leaves out a stock that already ran", () => {
    const list = [sig({ ticker: "FIRED", status: "TRIGGERED" }), sig({ ticker: "FAR", tf: "W" }), sig({ ticker: "NEAR", tf: "D" }), sig({ ticker: "BREAK" }), sig({ ticker: "WATCH", status: "WATCH" })];
    const price: Record<string, number> = { FAR: 97, NEAR: 99.9, BREAK: 100.4, RAN: 104 };
    // Sitting at the level comes before running through it, whatever the timeframe.
    expect(rankUpcoming(list, (t) => price[t]).map((s) => s.ticker)).toEqual(["NEAR", "BREAK", "FAR"]);
    // 104 is four tenths of the way from the entry 100 to Target 1 at 110: the move has happened, so it is not coming up.
    expect(rankUpcoming([...list, sig({ ticker: "RAN" })], (t) => price[t]).map((s) => s.ticker)).toEqual(["NEAR", "BREAK", "FAR"]);
    expect([ranPast(sig({}), 103), ranPast(sig({}), 104), tradeBrief(sig({}), 104).word]).toEqual([false, true, "Already ran"]);
    // With no target level, one percent past the entry is the cut; a sweep enters on the close back and never counts.
    expect([ranPast(sig({ t1: null }), 100.9), ranPast(sig({ t1: null }), 101.1), ranPast(sig({ setup: "Blind Man" }), 104)]).toEqual([false, true, false]);
  });
});
