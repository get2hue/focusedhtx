import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard is one standalone HTML file, so the rule is read straight out of it.
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*ALL_SORT_START*/")[1]?.split("/*ALL_SORT_END*/")[0] ?? "";
type Key = {
  sym: string;
  hasData: boolean;
  firstBreakTs: number | null;
  gap: number;
  idx: number;
  lead?: number;
  held?: boolean;
  firstBreakDir?: "LONG" | "SHORT" | null;
  pmGap?: number;
  chg?: number;
  isEtf?: boolean;
};
type Filters = { long: boolean; short: boolean; gap: boolean; noEtf: boolean; gapMin?: number };
const { compareByFirstBreak, compareCards, passesFilters } = new Function(
  `${source}; return { compareByFirstBreak, compareCards, passesFilters };`,
)() as {
  compareByFirstBreak: (a: Key, b: Key) => number;
  compareCards: (mode: string, a: Key, b: Key) => number;
  passesFilters: (k: Key, f: Filters) => boolean;
};

const OPEN = 1_800_000_000;
const order = (keys: Key[]) => [...keys].sort(compareByFirstBreak).map((k) => k.sym);

describe("All list order", () => {
  it("puts the earliest first 15min break after the open first", () => {
    expect(
      order([
        { sym: "LATE", hasData: true, firstBreakTs: OPEN + 3 * 900, gap: 0.001, idx: 0 },
        { sym: "FIRST", hasData: true, firstBreakTs: OPEN + 900, gap: 0.02, idx: 1 },
        { sym: "MID", hasData: true, firstBreakTs: OPEN + 2 * 900, gap: 0.01, idx: 2 },
      ]),
    ).toEqual(["FIRST", "MID", "LATE"]);
  });

  it("lists tickers with no break after the broken ones, nearest a level first", () => {
    expect(
      order([
        { sym: "FAR", hasData: true, firstBreakTs: null, gap: 0.03, idx: 0 },
        { sym: "NEAR", hasData: true, firstBreakTs: null, gap: 0.002, idx: 1 },
        { sym: "BROKE", hasData: true, firstBreakTs: OPEN + 20 * 900, gap: 0.05, idx: 2 },
      ]),
    ).toEqual(["BROKE", "NEAR", "FAR"]);
  });

  it("on the same 15min candle, leads with the biggest move the way it broke, not list order", () => {
    expect(
      order([
        { sym: "AAPL", hasData: true, firstBreakTs: OPEN + 900, gap: 0.01, idx: 0, lead: 0.4 },
        { sym: "MSFT", hasData: true, firstBreakTs: OPEN + 900, gap: 0.01, idx: 1, lead: -0.2 },
        { sym: "INTU", hasData: true, firstBreakTs: OPEN + 900, gap: 0.01, idx: 14, lead: 6.5 },
      ]),
    ).toEqual(["INTU", "AAPL", "MSFT"]);
  });

  it("keeps tickers without prices at the end", () => {
    expect(
      order([
        { sym: "NONE", hasData: false, firstBreakTs: null, gap: Infinity, idx: 0 },
        { sym: "WAIT", hasData: true, firstBreakTs: null, gap: 0.01, idx: 1 },
      ]),
    ).toEqual(["WAIT", "NONE"]);
  });
});

describe("sort and filter choices", () => {
  const base = { hasData: true, firstBreakTs: null, gap: 0.01 };
  const none: Filters = { long: false, short: false, gap: false, noEtf: false };

  it("sorts by the biggest premarket gap, up or down", () => {
    const keys: Key[] = [
      { ...base, sym: "SMALL", idx: 0, pmGap: 0.3 },
      { ...base, sym: "DOWN", idx: 1, pmGap: -4.2 },
      { ...base, sym: "UP", idx: 2, pmGap: 2.5 },
    ];
    expect([...keys].sort((a, b) => compareCards("gap", a, b)).map((k) => k.sym)).toEqual(["DOWN", "UP", "SMALL"]);
  });

  it("drops funds when No ETFs is on", () => {
    expect(passesFilters({ ...base, sym: "SPY", idx: 0, isEtf: true }, { ...none, noEtf: true })).toBe(false);
    expect(passesFilters({ ...base, sym: "AAPL", idx: 1, isEtf: false }, { ...none, noEtf: true })).toBe(true);
  });

  it("puts leading longs or leading shorts first by the signed premarket gap", () => {
    const keys = [
      { ...base, sym: "UP2", idx: 0, pmGap: 2 },
      { ...base, sym: "DOWN5", idx: 1, pmGap: -5 },
      { ...base, sym: "UP4", idx: 2, pmGap: 4 },
      { ...base, sym: "DOWN1", idx: 3, pmGap: -1 },
    ];
    expect([...keys].sort((a, b) => compareCards("gapUp", a, b)).map((k) => k.sym)).toEqual(["UP4", "UP2", "DOWN1", "DOWN5"]);
    expect([...keys].sort((a, b) => compareCards("gapDown", a, b)).map((k) => k.sym)).toEqual(["DOWN5", "DOWN1", "UP2", "UP4"]);
  });

  it("counts a gapper with no break yet as long when gapping up and short when gapping down", () => {
    const up = { ...base, sym: "UP", idx: 0, pmGap: 3, firstBreakDir: null }, down = { ...base, sym: "DN", idx: 1, pmGap: -3, firstBreakDir: null };
    expect(passesFilters(up, { ...none, gap: true, long: true })).toBe(true);
    expect(passesFilters(down, { ...none, gap: true, long: true })).toBe(false);
    expect(passesFilters(down, { ...none, gap: true, short: true })).toBe(true);
    // Once it breaks, the break decides; without PM gappers a stock with no break stays out.
    expect(passesFilters({ ...up, firstBreakDir: "SHORT" }, { ...none, gap: true, long: true })).toBe(false);
    expect(passesFilters(up, { ...none, long: true })).toBe(false);
  });

  it("keeps only gaps of 1% or more for PM gappers", () => {
    expect(passesFilters({ ...base, sym: "A", idx: 0, pmGap: 0.99 }, { ...none, gap: true })).toBe(false);
    expect(passesFilters({ ...base, sym: "B", idx: 1, pmGap: -1.4 }, { ...none, gap: true })).toBe(true);
  });

  it("uses a smaller gap for the short lists when one is given", () => {
    expect(passesFilters({ ...base, sym: "Q", idx: 0, pmGap: -0.52 }, { ...none, gap: true, gapMin: 0.25 })).toBe(true);
    expect(passesFilters({ ...base, sym: "S", idx: 1, pmGap: 0.1 }, { ...none, gap: true, gapMin: 0.25 })).toBe(false);
  });

  it("keeps every card on the short tabs: a zero minimum hides no ticker", () => {
    expect(passesFilters({ ...base, sym: "S", idx: 0, pmGap: 0.1 }, { ...none, gap: true, gapMin: 0 })).toBe(true);
    expect(passesFilters({ ...base, sym: "F", idx: 1, pmGap: 0 }, { ...none, gap: true, gapMin: 0 })).toBe(true);
  });

  it("keeps only the chosen break direction", () => {
    const long: Key = { ...base, sym: "L", idx: 0, firstBreakTs: OPEN, firstBreakDir: "LONG" };
    const short: Key = { ...base, sym: "S", idx: 1, firstBreakTs: OPEN, firstBreakDir: "SHORT" };
    expect(passesFilters(long, { ...none, long: true })).toBe(true);
    expect(passesFilters(short, { ...none, long: true })).toBe(false);
    expect(passesFilters(short, { ...none, long: true, short: true })).toBe(true);
  });
});

describe("Leading 15min break: who leads right now", () => {
  it("puts a break that still holds ahead of an earlier one that failed", () => {
    const keys = [
      { sym: "FAILED", hasData: true, firstBreakTs: OPEN + 900, gap: 0, idx: 0, lead: 3, held: false },
      { sym: "HOLDING", hasData: true, firstBreakTs: OPEN + 3 * 900, gap: 0, idx: 1, lead: 1, held: true },
      { sym: "NONE", hasData: true, firstBreakTs: null, gap: 0, idx: 2 },
    ] as Key[];
    expect(order(keys)).toEqual(["HOLDING", "FAILED", "NONE"]);
  });
});

describe("Leading order follows the break held now and the live move", () => {
  const k = (sym: string, dir: "LONG" | "SHORT" | null, held: boolean, chg: number, idx: number): Key => ({
    sym, hasData: true, firstBreakTs: dir ? OPEN + 900 : null, firstBreakDir: dir, held, chg, lead: dir ? chg * (dir === "SHORT" ? -1 : 1) : 0, gap: 0, pmGap: 0, idx,
  });
  const keys = [k("LONGFAIL", "LONG", false, 2, 0), k("SHORTHOLD", "SHORT", true, -1.5, 1), k("LONGHOLD", "LONG", true, 0.8, 2), k("BIGLONG", "LONG", true, 3, 3), k("NONE", null, false, 0.2, 4)];
  const by = (mode: string) => [...keys].sort((a, b) => compareCards(mode, a, b)).map((x) => x.sym);
  it("Leading 15min break: holding breaks by how far they have run, then failed, then no break", () => {
    expect(by("break")).toEqual(["BIGLONG", "SHORTHOLD", "LONGHOLD", "LONGFAIL", "NONE"]);
  });
  it("Leading longs: holding longs by gain, then failed longs, no break, and shorts last", () => {
    expect(by("gapUp")).toEqual(["BIGLONG", "LONGHOLD", "LONGFAIL", "NONE", "SHORTHOLD"]);
  });
  it("Leading shorts: holding shorts first and holding longs last", () => {
    expect(by("gapDown")).toEqual(["SHORTHOLD", "NONE", "LONGFAIL", "LONGHOLD", "BIGLONG"]);
  });
  it("Long breaks filter keeps only tickers whose break now is long", () => {
    expect(keys.filter((x) => passesFilters(x, { long: true, short: false, gap: false, noEtf: false })).map((x) => x.sym)).toEqual(["LONGFAIL", "LONGHOLD", "BIGLONG"]);
  });
});
