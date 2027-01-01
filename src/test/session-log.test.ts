import { describe, expect, it } from "vitest";
import { beat, etDayOf, etMoment, isMarketHoliday, judge, marketHolidays, outcomeOf, recentSessions, scoreSession, sessionAt, settled, type Fired, type LiveSeen } from "@/lib/session/log";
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
  it("has no session on a market holiday: Christmas and New Year's Day fall back to the last trading day", () => {
    expect([...marketHolidays(2026)].sort()).toEqual(["2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25"]);
    expect(isMarketHoliday("2027-01-01")).toBe(true); expect(isMarketHoliday("2026-12-31")).toBe(false);
    // New Year's Day 2028 is a Saturday: the Friday before stays a session.
    expect(isMarketHoliday("2027-12-31")).toBe(false); expect(isMarketHoliday("2027-12-24")).toBe(true);
    expect(sessionAt(etMoment("2027-01-01", 720))).toEqual({ day: "2026-12-31", open: false, closed: true });
    expect(sessionAt(etMoment("2026-12-25", 600)).day).toBe("2026-12-24");
    // The review's list of sessions comes from the calendar: weekdays, without the holidays.
    expect(recentSessions(etMoment("2027-01-01", 720), 6)).toEqual(["2026-12-31", "2026-12-30", "2026-12-29", "2026-12-28", "2026-12-24", "2026-12-23"]);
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

describe("Focused tickers outside the open tab", () => {
  const fired = at("10:30");
  it("does not count an entry as missed when its ticker joined the open tab after it fired", () => {
    // The All tab was opened at 13:00: the morning entry shows at once, but it could not have been shown before.
    expect(judge("focused", fired, at("13:00"), open, at("13:00"))).toEqual({ verdict: "AWAY", delayMin: null });
    expect(judge("focused", fired, null, open, at("13:00")).verdict).toBe("AWAY");
    // Watched since the open: judged on when it was shown, as before.
    expect(judge("focused", fired, fired + 120, open, at("09:30")).verdict).toBe("CALLED");
    expect(judge("focused", fired, fired + 600, open, at("09:30")).verdict).toBe("LATE");
  });
  it("reads an older Focused record that was never shown in time as not watched, and leaves the other pages alone", () => {
    expect(settled("focused", "MISSED", null)).toBe("AWAY"); expect(settled("focused", "MISSED", 110)).toBe("AWAY");
    expect(settled("focused", "LATE", 20)).toBe("AWAY"); expect(settled("focused", "LATE", 9)).toBe("LATE"); expect(settled("focused", "CALLED", 3)).toBe("CALLED");
    expect(settled("potter", "MISSED", null)).toBe("MISSED"); expect(settled("ellyd", "MISSED", null)).toBe("MISSED");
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
  it("names what works: a setup on a timeframe that reaches target far more often than its page, with the tickers behind what loses", () => {
    const good = ["2026-12-15", DAY].flatMap((day) => Array.from({ length: 4 }, (_, i) => row({ day, symbol: `G${i}`, setup: "Breakout", tf: "15m", result: "WIN" })));
    const bad = Array.from({ length: 6 }, (_, i) => row({ symbol: i < 3 ? "NVDA" : `B${i}`, setup: "Breakdown", tf: "4H", result: "LOSS" }));
    const found = findPatterns([...good, ...bad]);
    const win = found.find((f) => f.kind === "WIN" && f.dim === "setup");
    expect(win).toMatchObject({ label: "Breakout", action: "KEEP", recurring: true });
    expect(win!.fact).toBe("8 of 8 finished Breakout entries reached target (100%).");
    expect(win!.detail).toBe("Potter as a whole: 57% reached target.");
    const loss = found.find((f) => f.kind === "LOSS" && f.dim === "setup");
    expect(loss!.detail).toBe("Potter as a whole: 43% stopped. Most often: NVDA (3), B3, B4.");
    // Never more than three findings of one kind for a page.
    for (const kind of ["WIN", "LOSS"] as const) expect(found.filter((f) => f.kind === kind).length).toBeLessThanOrEqual(3);
  });
});
