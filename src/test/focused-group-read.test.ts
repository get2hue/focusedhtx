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
const { groupRead } = new Function(`${source}; return { groupRead };`)() as { groupRead: (rows: Row[]) => Read };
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
});
