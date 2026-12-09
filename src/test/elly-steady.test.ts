import { describe, expect, it } from "vitest";
import { bestOf, steadyBest, type Ripe } from "@/lib/elly/live";

const row = (symbol: string, price = 100): Ripe => ({ symbol, name: symbol, dir: "LONG", price, gapPct: 2, changePct: 4, status: "FRESH", gapper: true, live: null, pick: null });
const ids = (rows: Ripe[]) => rows.map((r) => `${r.symbol}:${r.dir}`);

describe("EllyD steady decision shortlist", () => {
  it("retains every qualified match for the watchlist while the decision shortlist stays at six", () => {
    const matches = Array.from({ length: 18 }, (_, i) => row(`T${i}`));
    const confirmed = bestOf(matches, "UP", Infinity);
    expect(confirmed).toHaveLength(18);
    expect(steadyBest([], confirmed)).toHaveLength(6);
  });
  it("keeps six qualified selections despite a newcomer ranking higher, with live prices", () => {
    const original = ["A", "B", "C", "D", "E", "F"].map((s) => row(s));
    const latest = steadyBest(ids(original), [row("NEW"), ...original.map((r) => ({ ...r, price: 105 }))]);
    expect(latest.map((r) => r.symbol)).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(latest[0]?.price).toBe(105);
  });
  it("drops a no-longer-qualified ticker immediately and fills only its vacancy", () => {
    expect(steadyBest(["A:LONG", "B:LONG"], [row("C"), row("B")], 2).map((r) => r.symbol)).toEqual(["B", "C"]);
  });
  it("keeps ready pullbacks above retained runners", () => {
    expect(steadyBest(["RUN:LONG", "READY:LONG"], [{ ...row("RUN"), status: "WAIT" }, row("READY")], 2).map((r) => r.symbol)).toEqual(["READY", "RUN"]);
  });
  it("starts with the strongest matches when the page resets the selection scope", () => {
    expect(steadyBest([], [row("NEW"), row("A")], 1).map((r) => r.symbol)).toEqual(["NEW"]);
  });
});