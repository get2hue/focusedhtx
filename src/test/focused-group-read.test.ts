import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard is one standalone HTML file, so the rule is read straight out of it.
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*GROUP_READ_START*/")[1]?.split("/*GROUP_READ_END*/")[0] ?? "";
type Row = {
  sym: string; hasData: boolean; leanDir?: "LONG" | "SHORT" | null; kind?: string; closed?: boolean;
  armedDir?: "LONG" | "SHORT" | null; chg?: number; fresh?: boolean; entryTs?: number; side?: "LONG" | "SHORT";
};
type Read = {
  loaded: number; total: number; longs: number; shorts: number; none: number; lean: string;
  on: Row[]; ready: Row[]; done: Record<string, number>; strongest: Row | null; weakest: Row | null;
};
const sectorSource = html.split("/*SECTORS_START*/")[1]?.split("/*SECTORS_END*/")[0] ?? "";
const listSource = html.split("const LIST_SYMBOLS = ")[1]?.split(";")[0] ?? "[]";
type Sector = { name: string; total: number; loaded: number; longs: number; shorts: number; on: number; avgChg: number };
type Facts = { open: number; price: number; hi: number; lo: number; vwap: number; fiveDay: number; minute: number };
type TrendOut = { state: string; longs: string[]; shorts: string[]; of: number; closed: boolean };
const { trendLean, trendRead, trendText } = new Function(`${source}; return { trendLean, trendRead, trendText };`)() as {
  trendLean: (f: Partial<Facts> | null) => "LONG" | "SHORT" | null;
  trendRead: (rows: (Row & { trend?: Facts | null })[]) => TrendOut;
  trendText: (t: TrendOut) => string;
};
const { groupRead, groupActionRead, sectorRead } = new Function(`${source}; return { groupRead, groupActionRead, sectorRead };`)() as {
  groupRead: (rows: Row[]) => Read;
  groupActionRead: (read: Read) => string;
  sectorRead: (rows: (Row & { sector?: string })[]) => Sector[];
};
const { SECTORS, SECTOR_OF } = new Function(`${sectorSource}; return { SECTORS, SECTOR_OF };`)() as {
  SECTORS: Record<string, string>;
  SECTOR_OF: Record<string, string>;
};
const row = (sym: string, extra: Partial<Row> = {}): Row => ({ sym, hasData: true, kind: "wait", leanDir: null, chg: 0, ...extra });

describe("Focused group read", () => {
  it("leans the way most of the group holds a break, and is split when neither side has twice the other", () => {
    const short = [row("A", { leanDir: "SHORT" }), row("B", { leanDir: "SHORT" }), row("C", { leanDir: "LONG" }), row("D")];
    expect(groupRead(short)).toMatchObject({ lean: "short", longs: 1, shorts: 2, none: 1 });
    expect(groupRead([row("A", { leanDir: "LONG" }), row("B", { leanDir: "SHORT" })]).lean).toBe("mixed");
    expect(groupRead([row("A"), row("B")]).lean).toBe("none");
  });

  it("lists open trades newest-first with fresh ones on top, and armed breaks without a trade by their move", () => {
    const read = groupRead([
      row("OLD", { kind: "live", entryTs: 100 }),
      row("NEW", { kind: "live", entryTs: 50, fresh: true }),
      row("ARM1", { armedDir: "SHORT", chg: -0.5 }),
      row("ARM2", { armedDir: "SHORT", chg: -2 }),
      row("SHUT", { armedDir: "LONG", closed: true }),
      row("NODATA", { hasData: false }),
    ]);
    expect(read.on.map((r) => r.sym)).toEqual(["NEW", "OLD"]);
    expect(read.ready.map((r) => r.sym)).toEqual(["ARM2", "ARM1"]);
    expect(read).toMatchObject({ loaded: 5, total: 6 });
  });

  it("names armed tickers and open trades in the folded headline", () => {
    const read = groupRead([
      row("QQQ", { armedDir: "SHORT", chg: -2 }), row("SPY", { armedDir: "SHORT", chg: -1 }),
      row("IWM", { armedDir: "LONG", chg: 0.5 }),
    ]);
    expect(groupActionRead(read)).toBe("2 short-armed: QQQ, SPY · IWM long-armed · no trades on");
    expect(groupActionRead(groupRead([row("IWM", { kind: "live", side: "LONG" })]))).toBe("IWM long on");
  });

  it("counts finished trades by result and names the strongest and weakest ticker", () => {
    const read = groupRead([
      row("T", { kind: "target", chg: 1.5 }), row("G", { kind: "gain", chg: 0.2 }),
      row("F1", { kind: "failed", chg: -0.4 }), row("F2", { kind: "failed", chg: -3 }),
    ]);
    expect(read.done).toEqual({ target: 1, gain: 1, flat: 0, failed: 2 });
    expect(read.strongest?.sym).toBe("T");
    expect(read.weakest?.sym).toBe("F2");
  });

  it("orders sectors from the leading one to the declining one, with unloaded sectors last", () => {
    const read = sectorRead([
      { ...row("A", { chg: -2, leanDir: "SHORT" }), sector: "Energy" },
      { ...row("B", { chg: -1, leanDir: "SHORT", kind: "live" }), sector: "Energy" },
      { ...row("C", { chg: 1.5, leanDir: "LONG" }), sector: "Semiconductors" },
      { ...row("D", { chg: 0.5 }), sector: "Semiconductors" },
      { ...row("E", { hasData: false }), sector: "Transports" },
    ]);
    expect(read.map((sec) => sec.name)).toEqual(["Semiconductors", "Energy", "Transports"]);
    expect(read[0]).toMatchObject({ avgChg: 1, longs: 1, shorts: 0, loaded: 2, total: 2 });
    expect(read[1]).toMatchObject({ avgChg: -1.5, shorts: 2, on: 1 });
    expect((read[1] as unknown as { worst: Row }).worst.sym).toBe("A");
    expect((read[0] as unknown as { best: Row }).best.sym).toBe("C");
  });

  it("puts every stock of the All tab in exactly one sector", () => {
    const list = JSON.parse(listSource) as string[];
    const stocks = list.slice(list.indexOf("AAPL"));
    const listed = Object.values(SECTORS).flatMap((names) => names.split(" "));
    expect(stocks.filter((sym) => !SECTOR_OF[sym])).toEqual([]);
    expect(listed.filter((sym, i) => listed.indexOf(sym) !== i)).toEqual([]);
    expect(listed.filter((sym) => !stocks.includes(sym))).toEqual([]);
  });

  it("lists every selected-sector ticker that passes the top filters in the chosen order", () => {
    const sortSource = html.split("/*ALL_SORT_START*/")[1]?.split("/*ALL_SORT_END*/")[0] ?? "";
    type Key = { sym: string; sector: string; hasData: boolean; firstBreakDir: string; pmGap: number; chg: number };
    type Filters = { sector: string; long: boolean; short: boolean; gap: boolean; gapMin: number };
    const { passesFilters, compareCards } = new Function(`${sortSource}; return { passesFilters, compareCards };`)() as {
      passesFilters: (key: Key, filters: Filters) => boolean;
      compareCards: (mode: string, a: Key, b: Key) => number;
    };
    const keys: Key[] = [
      { sym: "F", sector: "EVs & Autos", hasData: true, firstBreakDir: "SHORT", pmGap: -2, chg: -3 },
      { sym: "XPEV", sector: "EVs & Autos", hasData: true, firstBreakDir: "LONG", pmGap: 3, chg: 6 },
      { sym: "NVDA", sector: "Semiconductors", hasData: true, firstBreakDir: "LONG", pmGap: 4, chg: 8 },
      { sym: "TSLA", sector: "EVs & Autos", hasData: true, firstBreakDir: "LONG", pmGap: 0.5, chg: 2 },
      { sym: "LCID", sector: "EVs & Autos", hasData: true, firstBreakDir: "LONG", pmGap: 2, chg: 10 },
    ];
    const filters: Filters = { sector: "EVs & Autos", long: true, short: false, gap: true, gapMin: 1 };
    const match = (f: Filters) => keys.filter((key) => passesFilters(key, f)).sort((a, b) => compareCards("change", a, b)).map((key) => key.sym);
    expect(match(filters)).toEqual(["LCID", "XPEV"]);
    expect(match({ ...filters, long: false, gap: false })).toEqual(["LCID", "XPEV", "TSLA", "F"]);
    expect(match({ ...filters, sector: "" })).toEqual(["LCID", "NVDA", "XPEV"]);
  });
});

describe("Focused trend read", () => {
  const up: Facts = { open: 100, price: 101.8, hi: 102, lo: 99.5, vwap: 101, fiveDay: 3, minute: 640 };
  const down: Facts = { open: 100, price: 98.2, hi: 100.5, lo: 98, vwap: 99, fiveDay: -3, minute: 640 };
  const t = (sym: string, trend: Facts) => ({ sym, hasData: true, trend });

  it("leans long only above the open and VWAP, in the top 30% of today's range, with the last five sessions up", () => {
    expect(trendLean(up)).toBe("LONG");
    expect(trendLean(down)).toBe("SHORT");
    expect(trendLean({ ...up, fiveDay: -1 })).toBeNull();
    expect(trendLean({ ...up, vwap: 101.9 })).toBeNull();
    expect(trendLean({ ...up, price: 101.2 })).toBeNull();
    expect(trendLean({ ...up, fiveDay: NaN })).toBeNull();
  });
  it("makes no call before 10:30 ET", () => {
    const early = trendRead([t("A", { ...up, minute: 615 }), t("B", { ...up, minute: 615 })]);
    expect(early.state).toBe("early");
    expect(trendText(early)).toBe("Too early to call a trend · read at 10:30 ET");
  });
  it("says which side to focus on when two or more lean one way and at least twice the other side", () => {
    const short = trendRead([t("QQQ", down), t("SPY", down), t("IWM", { ...down, price: 99.5 })]);
    expect(short).toMatchObject({ state: "short", shorts: ["QQQ", "SPY"], of: 3 });
    expect(trendText(short)).toBe("Focus on shorts · 2 of 3 trending down: QQQ, SPY");
    expect(trendRead([t("A", up), t("B", down), t("C", up)]).state).toBe("long");
    const split = trendRead([t("A", up), t("B", down)]);
    expect(split.state).toBe("none");
    expect(trendText(split)).toBe("No clear side · 1 trending up, 1 down");
    expect(trendText(trendRead([t("A", { ...up, price: 100.1 })]))).toBe("No trend forming");
  });
});
