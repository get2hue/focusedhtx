import { describe, expect, it } from "vitest";
import { intradayMomentum, sortBest } from "@/lib/elly/best-sort";
import { gapOf } from "@/lib/elly/gaps";
import type { Ripe } from "@/lib/elly/live";

const row = (symbol: string, dir: "LONG" | "SHORT", gapPct: number): Ripe => ({
  symbol, name: symbol, dir, gapPct, price: 100, changePct: gapPct,
  status: "FRESH", gapper: true, live: null, pick: null,
});
const rows = [row("READY", "LONG", 2), row("GAP", "SHORT", -8), row("RUN", "LONG", 3)];

describe("EllyD qualifying ticker sort", () => {
  it("keeps the existing setup-strength ranking without changing its input", () => {
    const sorted = sortBest(rows, "STRENGTH", new Map());
    expect(sorted.map((r) => r.symbol)).toEqual(["READY", "GAP", "RUN"]);
    expect(sorted).not.toBe(rows);
  });
  it("ranks the largest absolute gap first for calls and puts", () => {
    expect(sortBest(rows, "GAP", new Map()).map((r) => r.symbol)).toEqual(["GAP", "RUN", "READY"]);
    expect(rows.map((r) => r.symbol)).toEqual(["READY", "GAP", "RUN"]);
  });
  it("ranks intraday movement in the setup direction, not the premarket gap", () => {
    const momentum = new Map([["READY", 1], ["GAP", -3], ["RUN", 5]]);
    expect(sortBest(rows, "MOMENTUM", momentum).map((r) => r.symbol)).toEqual(["RUN", "GAP", "READY"]);
  });
  it("shows only the 1%+ gappers, in the strength order, for the gapped choice", () => {
    const mixed = [rows[0]!, { ...rows[1]!, gapper: false }, rows[2]!];
    expect(sortBest(mixed, "GAPPED", new Map()).map((r) => r.symbol)).toEqual(["READY", "RUN"]);
    expect(mixed).toHaveLength(3);
  });
  it("puts unavailable intraday data last and retains every qualifying stock", () => {
    expect(sortBest(rows, "MOMENTUM", new Map([["GAP", -2]])).map((r) => r.symbol)).toEqual(["GAP", "READY", "RUN"]);
  });
  it("measures momentum from the first regular-session price and not yesterday or premarket", () => {
    const gap = gapOf({ symbol: "RUN", name: "RUN", prev: 90, open: 1000, t: [700, 1000, 1300], c: [95, 100, 105] });
    if (!gap) throw new Error("Missing test prices");
    expect(intradayMomentum(gap)).toBe(5);
  });
  it("has no intraday momentum before the regular session starts", () => {
    const gap = gapOf({ symbol: "PRE", name: "PRE", prev: 90, open: 1000, t: [400, 700], c: [95, 100] });
    if (!gap) throw new Error("Missing test prices");
    expect(intradayMomentum(gap)).toBeNull();
  });
});