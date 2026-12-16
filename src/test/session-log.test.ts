import { describe, expect, it } from "vitest";
import { beat, etDayOf, etMoment, judge, outcomeOf, scoreSession, sessionAt, type Fired, type LiveSeen } from "@/lib/session/log";
import { findPatterns, stats, timeBucket, type Row } from "@/lib/session/patterns";
import { sessionCloses } from "@/lib/session/replay";

const DAY = "2026-12-16"; // a Wednesday, standard time
const at = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return etMoment(DAY, h! * 60 + m!); };
const open = [{ from: at("09:30"), to: at("16:00") }];

describe("session clock", () => {
  it("places New York times on the day", () => {
    expect(new Date(at("09:30") * 1000).toISOString()).toBe("2026-12-16T14:30:00.000Z");
    expect(etDayOf(at("15:59"))).toBe(DAY);
  });
  it("names the session that is trading, closed, or the last one before the open", () => {
    expect(sessionAt(at("10:00"))).toEqual({ day: DAY, open: true, closed: false });
    expect(sessionAt(at("16:00"))).toEqual({ day: DAY, open: false, closed: true });
    expect(sessionAt(at("08:00"))).toEqual({ day: "2026-12-15", open: false, closed: true });
    // Saturday falls back to Friday's session.
    expect(sessionAt(etMoment("2026-12-19", 720)).day).toBe("2026-12-18");
  });
  it("lists the hourly closes with the 16:00 close last", () => {
    expect(sessionCloses(DAY, 60).map((t) => new Date(t * 1000).toISOString().slice(11, 16))).toEqual(["15:30", "16:30", "17:30", "18:30", "19:30", "20:30", "21:00"]);
  });
  it("extends the open stretch and starts a new one after a silence", () => {
    expect(beat([{ from: 0, to: 100 }], 160)).toEqual([{ from: 0, to: 160 }]);
    expect(beat([{ from: 0, to: 100 }], 1000)).toEqual([{ from: 0, to: 100 }, { from: 1000, to: 1000 }]);
  });
});

describe("judging an entry", () => {
  const fired = at("10:30");
  it("is called when shown inside the page's allowance", () => {
    expect(judge("focused", fired, fired + 4 * 60, open)).toEqual({ verdict: "CALLED", delayMin: 4 });
    expect(judge("potter", fired, fired + 11 * 60, open).verdict).toBe("CALLED");
  });
  it("is late after the allowance and missed past 45 minutes", () => {
    expect(judge("focused", fired, fired + 9 * 60, open)).toEqual({ verdict: "LATE", delayMin: 9 });
    expect(judge("focused", fired, fired + 60 * 60, open).verdict).toBe("MISSED");
  });
  it("is missed when never shown with the page open, away when the page was closed", () => {
    expect(judge("matty", fired, null, open).verdict).toBe("MISSED");
    expect(judge("matty", fired, null, []).verdict).toBe("AWAY");
    // Opened two hours later: the old entry shows at once, but the page was not there for it.
    expect(judge("focused", fired, fired + 7200, [{ from: fired + 7200, to: fired + 9000 }]).verdict).toBe("AWAY");
  });
});

describe("outcome of an entry", () => {
  const f = { dir: "LONG" as const, firedAt: 100, entry: 100, stop: 98, target: 104 };
  it("wins on a wick to target and loses on a close through the stop", () => {
    expect(outcomeOf([{ t: 100, h: 101, l: 99, c: 100 }, { t: 200, h: 104.2, l: 100, c: 103 }], f)).toEqual({ result: "WIN", bestPct: 4.2 });
    expect(outcomeOf([{ t: 100, h: 101, l: 97, c: 99 }, { t: 200, h: 100, l: 96, c: 97 }], f)).toEqual({ result: "LOSS", bestPct: 1 });
  });
  it("ignores candles before the entry and stays open otherwise", () => {
    expect(outcomeOf([{ t: 50, h: 110, l: 90, c: 95 }, { t: 100, h: 102, l: 97.5, c: 101 }], f)).toEqual({ result: "OPEN", bestPct: 2 });
  });
});

describe("scoring a session", () => {
  const fire = (key: string, hhmm: string): Fired => ({ key, symbol: key, dir: "LONG", setup: "Breakout", tf: "4H", firedAt: at(hhmm), entry: 10, stop: 9, target: 12, result: "WIN", bestPct: 20 });
  const live = (key: string, hhmm: string | null): LiveSeen => ({ key, symbol: key, dir: "LONG", setup: "Breakout", tf: "4H", shownAt: hhmm ? at(hhmm) : null, firedAt: null, entry: 10, stop: 9, target: 12 });
  it("matches replayed entries with what was shown, flags unconfirmed alerts and drops carried ones", () => {
    const { rows, drop } = scoreSession("potter", [fire("A", "10:30"), fire("B", "11:30")], [live("A", "10:38"), live("GHOST", "12:00"), live("OLD", "09:31")], open, new Set(["OLD"]));
    expect(rows.map((r) => [r.key, r.verdict])).toEqual([["A", "CALLED"], ["B", "MISSED"], ["GHOST", "UNCONFIRMED"]]);
    expect(rows[0]!.delayMin).toBe(8);
    expect(drop).toEqual(["OLD"]);
  });
});

describe("recurring patterns", () => {
  const row = (over: Partial<Row>): Row => ({ page: "potter", day: DAY, symbol: "AAA", dir: "LONG", setup: "Breakout", tf: "4H", firedAt: at("10:30"), verdict: "CALLED", result: "OPEN", delayMin: 3, bestPct: 1, ...over });
  it("counts what was not called among entries fired with the page open", () => {
    const s = stats([row({}), row({ verdict: "MISSED", result: "WIN", delayMin: null }), row({ verdict: "AWAY", result: "WIN" }), row({ verdict: "UNCONFIRMED" })]);
    expect(s).toMatchObject({ entries: 4, watched: 2, notCalled: 1, winsNotCalled: 1, wins: 2, away: 1, unconfirmed: 1 });
  });
  it("names the part of the session", () => {
    expect(timeBucket(at("09:45"))).toBe("the first hour (9:30–10:30)");
    expect(timeBucket(at("15:30"))).toBe("the last hour (15:00–16:00)");
  });
  it("flags a setup that keeps stopping out across sessions as a rewrite, and a single session as a review", () => {
    const losers = (day: string) => Array.from({ length: 4 }, (_, i) => row({ day, symbol: `L${i}`, setup: "Retest", result: "LOSS" }));
    const winners = Array.from({ length: 8 }, (_, i) => row({ symbol: `W${i}`, result: "WIN" }));
    const two = findPatterns([...losers(DAY), ...losers("2026-12-15"), ...winners]).find((f) => f.kind === "LOSS" && f.dim === "setup");
    expect(two).toMatchObject({ label: "Retest", action: "REWRITE", recurring: true, days: 2 });
    expect(two!.fact).toBe("8 of 8 finished Retest entries stopped out before target (100%).");
    const one = findPatterns([...losers(DAY), row({ setup: "Retest", result: "LOSS", symbol: "L9" }), ...winners]).find((f) => f.kind === "LOSS" && f.dim === "setup");
    expect(one).toMatchObject({ action: "REVIEW", recurring: false });
  });
  it("flags a timeframe whose entries are not called, and says nothing for a clean log", () => {
    const missed = ["2026-12-15", DAY].flatMap((day) => Array.from({ length: 3 }, (_, i) => row({ day, symbol: `M${i}`, tf: "1H", verdict: "MISSED", delayMin: null })));
    const called = Array.from({ length: 10 }, (_, i) => row({ symbol: `C${i}` }));
    const f = findPatterns([...missed, ...called]).find((x) => x.kind === "MISS" && x.dim === "tf");
    expect(f).toMatchObject({ label: "1H", action: "REWRITE" });
    expect(f!.fact).toContain("6 of 6 1H setups");
    expect(findPatterns(called)).toEqual([]);
  });
  it("reports a closed page as no rule problem", () => {
    const f = findPatterns(Array.from({ length: 5 }, (_, i) => row({ symbol: `A${i}`, verdict: "AWAY", delayMin: null }))).find((x) => x.kind === "AWAY");
    expect(f).toMatchObject({ action: "REVIEW" });
  });
});
