import { describe, expect, it } from "vitest";
import { entryPct, entryPnl, logToCsv, parseAmount, project, sizePosition, totalPct, totalPnl, type LogEntry } from "@/lib/calculator";

const INPUT = { balance: 10000, contractCost: 65, allocationPct: 100, targetPct: 30 };

describe("Contract calculator", () => {
  it("sizes $10,000 at $65 a contract to 153 contracts, $9,945 deployed, $55 left and a $2,983.50 target", () => {
    expect(sizePosition(INPUT)).toEqual({ contracts: 153, deployed: 9945, remaining: 55, target: 2983.5 });
  });

  it("uses only the allocated share of the balance", () => {
    expect(sizePosition({ ...INPUT, allocationPct: 50 })).toMatchObject({ contracts: 76, deployed: 4940, remaining: 5060 });
  });

  it("buys nothing when the contract cost is missing or above the balance", () => {
    expect(sizePosition({ ...INPUT, contractCost: 0 }).contracts).toBe(0);
    expect(sizePosition({ ...INPUT, contractCost: 20000 })).toMatchObject({ contracts: 0, deployed: 0, remaining: 10000, target: 0 });
  });

  it("compounds day by day from the previous day's end balance", () => {
    const rows = project(INPUT, 3);
    expect(rows[0]).toEqual({ day: 1, start: 10000, contracts: 153, deployed: 9945, gain: 2983.5, end: 12983.5 });
    expect(rows[1]).toEqual({ day: 2, start: 12983.5, contracts: 199, deployed: 12935, gain: 3880.5, end: 16864 });
    expect(rows[2]).toEqual({ day: 3, start: 16864, contracts: 259, deployed: 16835, gain: 5050.5, end: 21914.5 });
  });

  it("totals the session log as end minus start for every entry", () => {
    const e = (start: number, end: number): LogEntry => ({ id: `${start}`, date: "2026-11-30", day: 1, contracts: 10, start, end });
    expect(entryPnl(e(10000, 9400))).toBe(-600);
    expect(totalPnl([e(10000, 12983.5), e(12983.5, 12383.5)])).toBe(2383.5);
    expect(totalPnl([])).toBe(0);
  });

  it("works out the percentage made from the start and end balance", () => {
    const e = (start: number, end: number): LogEntry => ({ id: `${start}`, date: "2026-11-30", day: 1, contracts: 10, start, end });
    expect(entryPct(e(10000, 12500))).toBe(25);
    expect(entryPct(e(10000, 9400))).toBe(-6);
    expect(entryPct(e(0, 500))).toBe(0);
    expect(totalPct([e(10000, 12000), e(12000, 11000)])).toBe(10);
    expect(totalPct([])).toBe(0);
  });

  it("exports the log with its P&L and reads typed amounts", () => {
    const csv = logToCsv([{ id: "a", date: "2026-11-30", day: 1, contracts: 16, start: 10000, end: 10450.25 }]);
    expect(csv.split("\n")[1]).toBe('"2026-11-30","1","16","10000.00","10450.25","450.25","4.50%"');
    expect(parseAmount("$10,000.50")).toBe(10000.5);
    expect(parseAmount("30%")).toBe(30);
  });
});
