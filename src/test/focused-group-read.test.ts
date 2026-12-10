import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard is one standalone HTML file, so the rule is read straight out of it.
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*GROUP_READ_START*/")[1]?.split("/*GROUP_READ_END*/")[0] ?? "";
type Row = {
  sym: string; hasData: boolean; leanDir?: "LONG" | "SHORT" | null; kind?: string; closed?: boolean;
  armedDir?: "LONG" | "SHORT" | null; chg?: number; fresh?: boolean; entryTs?: number;
};
type Read = {
  loaded: number; total: number; longs: number; shorts: number; none: number; lean: string;
  on: Row[]; ready: Row[]; done: Record<string, number>; strongest: Row | null; weakest: Row | null;
};
const sectorSource = html.split("/*SECTORS_START*/")[1]?.split("/*SECTORS_END*/")[0] ?? "";
const listSource = html.split("const LIST_SYMBOLS = ")[1]?.split(";")[0] ?? "[]";
type Sector = { name: string; total: number; loaded: number; longs: number; shorts: number; on: number; avgChg: number };
const { groupRead, sectorRead } = new Function(`${source}; return { groupRead, sectorRead };`)() as {
  groupRead: (rows: Row[]) => Read;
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
});
