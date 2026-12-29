import { describe, expect, it } from "vitest";
import { cbSideOf, entriesFirst, entryRead, groupSameBox, hotTickers, INSIDE_SETUPS, insideConfig, insideOnly, isInsideSetup, matchesBoard, WALL_SETUPS } from "@/lib/potter/board";
import { POTTER_CONFIG } from "@/lib/potter/config";
import { boxRead } from "@/lib/potter/box-map";
import { confirmRuleText, confirmTfOf, rankSignals, type ScanResult, type Signal, type Status, type Structure, type Tf } from "@/lib/potter/engine";
import { livePrice } from "@/lib/potter/live";

const sig = (over: Partial<Signal> & { ticker: string }): Signal => ({
  tf: "4H", status: "TRIGGERED", dir: "Long", trigger: 100, stop: 99, live: 100, targets: [{ price: 106, label: "" }], quality: "CLEAN",
  rr1: 2, sameBoxOn: [], flags: [], bars: [], topTouches: 2, floorTouches: 2, box: { atr: 1 }, ...over,
}) as unknown as Signal;

describe("Potter fired entries: still enterable?", () => {
  // Calls in at 100, stop (the wall) 99, Target 1 at 106.
  const calls = sig({ ticker: "A" });
  it("is still an entry while under a third of the way to Target 1", () => {
    expect(entryRead(calls, 101)).toMatchObject({ state: "HERE", word: "Entry is here" });
    expect(entryRead(calls, 101)!.toT1Pct).toBeCloseTo((5 / 101) * 100, 6);
  });
  it("is already moving between a third and two thirds, and not to chase past that", () => {
    expect(entryRead(calls, 103)!.state).toBe("MOVING");
    expect(entryRead(calls, 104.5)!.state).toBe("LATE");
    expect(entryRead(calls, 107)).toMatchObject({ state: "LATE", progress: 1 });
  });
  it("says the stop is crossed once price is back through the wall", () => {
    expect(entryRead(calls, 98.5)!.state).toBe("STOPPED");
  });
  it("mirrors for puts and reads nothing for a setup that has not fired", () => {
    const puts = sig({ ticker: "P", dir: "Short", trigger: 100, stop: 101, targets: [{ price: 94, label: "" }] });
    expect(entryRead(puts, 99.5)!.state).toBe("HERE");
    expect(entryRead(puts, 95)!.state).toBe("LATE");
    expect(entryRead(puts, 101.2)!.state).toBe("STOPPED");
    expect(entryRead(sig({ ticker: "W", status: "WATCH" }), 100)).toBeNull();
  });
  it("lists fired setups still at their entry before ones that moved or stopped, and leaves the rest in place", () => {
    const list = [sig({ ticker: "LATE", live: 105 }), sig({ ticker: "STOP", live: 98 }), sig({ ticker: "HERE", live: 100.5 }), sig({ ticker: "MOVE", live: 103 }), sig({ ticker: "READY", status: "READY" })];
    expect(entriesFirst(list).map((s) => s.ticker)).toEqual(["HERE", "MOVE", "LATE", "STOP", "READY"]);
  });
  it("uses the newest regular-hours price only when it is a sane step from the scan's", () => {
    const noon = Date.UTC(2026, 11, 28, 17, 0) / 1000, night = Date.UTC(2026, 11, 29, 2, 0) / 1000;
    expect(livePrice(100, { p: 100.4, t: noon, got: noon })).toBe(100.4);
    expect(livePrice(100, { p: 100.4, t: night, got: night })).toBe(100);
    expect(livePrice(100, { p: 120, t: noon, got: noon })).toBe(100);
    expect(livePrice(100, undefined)).toBe(100);
  });
});

describe("Potter board: one card per box", () => {
  it("folds the same box on several timeframes into one card and keeps a different box apart", () => {
    const list = [sig({ ticker: "ASML", tf: "4H", sameBoxOn: ["2H"] }), sig({ ticker: "RCL", tf: "45m" }), sig({ ticker: "ASML", tf: "2H", sameBoxOn: ["4H"] }), sig({ ticker: "ASML", tf: "24H" })];
    const groups = groupSameBox(list);
    expect(groups.map((g) => [g.lead.ticker, g.lead.tf, g.also.map((a) => a.tf)])).toEqual([["ASML", "4H", ["2H"]], ["RCL", "45m", []], ["ASML", "24H", []]]);
  });
  it("never folds across direction or state", () => {
    const list = [sig({ ticker: "X", tf: "4H", sameBoxOn: ["2H"] }), sig({ ticker: "X", tf: "2H", sameBoxOn: ["4H"], status: "WATCH" }), sig({ ticker: "Y", tf: "4H", sameBoxOn: ["2H"] }), sig({ ticker: "Y", tf: "2H", sameBoxOn: ["4H"], dir: "Short" })];
    expect(groupSameBox(list)).toHaveLength(4);
  });
});

describe("Potter ranking and confirmation wording", () => {
  const waiting = (ticker: string, status: Status, live: number, touches: number) => sig({ ticker, status, live, topTouches: touches, floorTouches: touches });
  it("orders Watch by the cleaner box first and Ready by the closest entry first", () => {
    expect(rankSignals([waiting("NEAR-THIN", "WATCH", 100.1, 2), waiting("FAR-STANDARD", "WATCH", 100.6, 3)]).map((s) => s.ticker)).toEqual(["FAR-STANDARD", "NEAR-THIN"]);
    expect(rankSignals([waiting("FAR-STANDARD", "READY", 100.6, 3), waiting("NEAR-THIN", "READY", 100.1, 2)]).map((s) => s.ticker)).toEqual(["NEAR-THIN", "FAR-STANDARD"]);
  });
  it("re-reads Ready tickers first, then Watch ones close to their line, within the cap", () => {
    const list = [waiting("W-FAR", "WATCH", 102, 3), waiting("W-NEAR", "WATCH", 100.2, 3), waiting("R2", "READY", 100.8, 3), waiting("R1", "READY", 100.1, 3), sig({ ticker: "FIRED" })];
    expect(hotTickers(list, 10, 0.5)).toEqual(["R1", "R2", "W-NEAR"]);
    expect(hotTickers(list, 2, 0.5)).toEqual(["R1", "R2"]);
  });
  it("confirms boxes up to 1H on the 15m close and 2H and longer on the 1H close", () => {
    for (const tf of ["15m", "30m", "45m", "1H"] as Tf[]) expect(confirmTfOf(tf)).toBe("15m");
    for (const tf of ["2H", "4H", "24H", "W", "M"] as Tf[]) expect(confirmTfOf(tf)).toBe("1H");
    expect(confirmRuleText()).toBe("15m on boxes up to 1H, 1H on 2H and longer");
  });
  it("words on the Box map why a range is not a box", () => {
    const range = (rejected: Structure["rejected"]): ScanResult => ({ signals: [], summary: { ticker: "T", state: "", position: "", nearest: "", price: 105, top: null, cb: null, floor: null },
      byTf: [{ tf: "4H", state: "RANGE", structures: [], signal: null, bars: [], live: 105, box: { kind: "RANGE", top: 110, floor: 100, cb: 105, height: 10, atr: 1, topTouches: 3, floorTouches: 3, quality: "CLEAN", ...(rejected ? { rejected } : {}) } as unknown as Structure }] });
    expect(boxRead(range("impulse"), "4H", ["4H"]).plan).toContain("no clear one-way move");
    expect(boxRead(range("duration"), "4H", ["4H"]).plan).toContain("shorter than");
    expect(boxRead(range("bounces"), "4H", ["4H"]).plan).toContain("fewer than 2 bounces");
  });
});

describe("Potter playbook filters", () => {
  const list = [
    sig({ ticker: "A", setup: "Breakout", live: 105, cb: 100 }), sig({ ticker: "B", setup: "Retest", live: 95, cb: 100 }),
    sig({ ticker: "C", setup: "Punchback", live: 101, cb: 100 }), sig({ ticker: "D", setup: "Cost Basis Break", live: 99, cb: 100 }),
  ];
  it("a setup filter lists exactly that setup", () => {
    for (const setup of [...WALL_SETUPS, ...INSIDE_SETUPS]) expect(list.filter((s) => matchesBoard(s, { setup, cb: null })).every((s) => s.setup === setup)).toBe(true);
    expect(list.filter((s) => matchesBoard(s, { setup: "Punchback", cb: null })).map((s) => s.ticker)).toEqual(["C"]);
    expect(list.filter((s) => matchesBoard(s, { setup: null, cb: null }))).toHaveLength(4);
  });
  it("the cost-basis filter lists the tickers priced on that side, and combines with a setup", () => {
    expect(list.filter((s) => matchesBoard(s, { setup: null, cb: "ABOVE" })).map((s) => s.ticker)).toEqual(["A", "C"]);
    expect(list.filter((s) => matchesBoard(s, { setup: null, cb: "BELOW" })).map((s) => s.ticker)).toEqual(["B", "D"]);
    expect(list.filter((s) => matchesBoard(s, { setup: "Retest", cb: "ABOVE" }))).toHaveLength(0);
    expect(cbSideOf({ live: 100, cb: 100 })).toBeNull();
  });
  it("inside-box entries stay off in the normal rules and come only from their own read", () => {
    expect(POTTER_CONFIG.wallEntriesOnly).toBe(true);
    expect(POTTER_CONFIG.earlyEntries).toBe(false);
    expect(insideConfig()).toMatchObject({ wallEntriesOnly: false, earlyEntries: true, intoSpaceOnly: POTTER_CONFIG.intoSpaceOnly, requireUntouchedSpace: POTTER_CONFIG.requireUntouchedSpace, hourlyConfirm: true });
    expect(insideOnly(list).map((s) => s.ticker)).toEqual(["C", "D"]);
    expect(isInsideSetup("Punchback")).toBe(true);
    expect(isInsideSetup("Breakout")).toBe(false);
    expect(isInsideSetup(null)).toBe(false);
  });
});
