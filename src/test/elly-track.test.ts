import { describe, expect, it } from "vitest";
import { beat, judge, observe, tally, type Track } from "@/lib/elly/track";

const T = 1_800_000_000, min = 60;
const open = [{ from: T - 30 * min, to: T + 60 * min }];

describe("observe: only the first time in each lane is kept", () => {
  it("records the first live entry call with the entry it showed", () => {
    expect(observe(undefined, { lane: "ENTER", entryAt: T }, T + 90)).toEqual({ calledAt: T + 90, calledLane: "ENTER", calledEntryAt: T });
    expect(observe({ calledAt: T + 90 }, { lane: "ENTER", entryAt: T + 3000 }, T + 3100)).toBeNull();
  });
  it("an early entry is a call from Trend starting", () => {
    expect(observe({ startAt: T - 600 }, { lane: "START_ENTER", entryAt: T }, T + 60)).toEqual({ calledAt: T + 60, calledLane: "START", calledEntryAt: T });
  });
  it("keeps the first Get ready, Trend starting and too-late listing", () => {
    expect(observe({}, { lane: "READY" }, T)).toEqual({ readyAt: T });
    expect(observe({ readyAt: T }, { lane: "READY" }, T + 60)).toBeNull();
    expect(observe({}, { lane: "START" }, T)).toEqual({ startAt: T });
    expect(observe({}, { lane: "LATE" }, T)).toEqual({ lateAt: T });
  });
});

describe("judge: how a fired entry was handled live", () => {
  it("called live when the lane showed that entry", () => {
    expect(judge(T, { calledAt: T + 2 * min, calledEntryAt: T }, open)).toEqual({ verdict: "CALLED", delayMin: 2 });
  });
  it("late when only a later entry was called", () => {
    expect(judge(T, { calledAt: T + 61 * min, calledEntryAt: T + 60 * min }, open)).toEqual({ verdict: "LATE", delayMin: 61 });
  });
  it("late when it was only listed as too late to chase", () => {
    expect(judge(T, { lateAt: T + 35 * min, readyAt: T - 5 * min }, open)).toEqual({ verdict: "LATE", delayMin: 35 });
  });
  it("seen when it was listed in a lane but its entry was never called", () => {
    const t: Track = { readyAt: T - 5 * min };
    expect(judge(T, t, open).verdict).toBe("SEEN");
    expect(judge(T, { startAt: T - 5 * min }, open).verdict).toBe("SEEN");
  });
  it("missed when the page was open and never listed it", () => {
    expect(judge(T, undefined, open)).toEqual({ verdict: "MISSED", delayMin: null });
  });
  it("set aside, not missed, when the page was closed at the entry", () => {
    expect(judge(T, undefined, []).verdict).toBe("AWAY");
    expect(judge(T, undefined, [{ from: T + 11 * min, to: T + 90 * min }]).verdict).toBe("AWAY");
    expect(judge(T, undefined, [{ from: T + 9 * min, to: T + 90 * min }]).verdict).toBe("MISSED");
  });
});

describe("beat: watching stretches", () => {
  it("extends the running stretch and starts a new one after a silence", () => {
    const one = beat([], T), two = beat(one, T + 60), three = beat(two, T + 60 + 181);
    expect(two).toEqual([{ from: T, to: T + 60 }]);
    expect(three).toEqual([{ from: T, to: T + 60 }, { from: T + 241, to: T + 241 }]);
  });
});

describe("tally: the day's count", () => {
  it("counts by verdict and leaves page-closed entries out of the winners", () => {
    const t = tally([{ verdict: "CALLED", result: "T1" }, { verdict: "CALLED", result: "STOP" }, { verdict: "MISSED", result: "T1" }, { verdict: "AWAY", result: "T1" }, { verdict: "SEEN", result: "OPEN" }]);
    expect(t).toMatchObject({ entries: 5, watched: 4, CALLED: 2, MISSED: 1, SEEN: 1, AWAY: 1, LATE: 0, winners: 2, winnersCalled: 1 });
  });
});
