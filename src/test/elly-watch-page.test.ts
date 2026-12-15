import { describe, expect, it } from "vitest";
import { readinessOf, steadyOrder, watchPage, type Slot } from "@/lib/elly/watch-page";

it("shows ten watchlist tickers at a time without losing later matches", () => {
  const tickers = Array.from({ length: 13 }, (_, i) => `T${i}`);
  expect(watchPage(tickers, 0)).toEqual(tickers.slice(0, 10));
  expect(watchPage(tickers, 1)).toEqual(["T10", "T11", "T12"]);
});

describe("EllyD steady watchlist order", () => {
  const slot = (key: string, sig = "READY", row = 0): Slot<number> => ({ key, sig, row });
  const keys = (rows: Slot<number>[]) => rows.map((r) => r.key);
  it("starts in the sort's order", () => {
    expect(keys(steadyOrder([], [slot("A"), slot("B"), slot("C")]))).toEqual(["A", "B", "C"]);
  });
  it("keeps rows in place when a refresh only reshuffles the ranking, with the newest data", () => {
    const out = steadyOrder([slot("A"), slot("B"), slot("C")], [slot("C", "READY", 9), slot("A"), slot("B")]);
    expect(keys(out)).toEqual(["A", "B", "C"]);
    expect(out[2]?.row).toBe(9);
  });
  it("slots a new setup in where the sort puts it, without moving the others", () => {
    expect(keys(steadyOrder([slot("B"), slot("A"), slot("C")], [slot("A"), slot("NEW"), slot("B"), slot("C")]))).toEqual(["B", "A", "NEW", "C"]);
    expect(keys(steadyOrder([slot("B"), slot("A")], [slot("TOP"), slot("A"), slot("B")]))).toEqual(["TOP", "B", "A"]);
  });
  it("moves a row whose setup changed to its sorted place", () => {
    expect(keys(steadyOrder([slot("A"), slot("B"), slot("C")], [slot("B"), slot("C"), slot("A", "WAIT")]))).toEqual(["B", "C", "A"]);
  });
  it("drops a setup that no longer qualifies, but holds one still being checked", () => {
    expect(keys(steadyOrder([slot("A"), slot("B"), slot("C")], [slot("A"), slot("C")]))).toEqual(["A", "C"]);
    expect(keys(steadyOrder([slot("A"), slot("B"), slot("C")], [slot("A"), slot("C")], new Set(["B"])))).toEqual(["A", "B", "C"]);
  });
});

it("a watchlist row is Act now at its pullback or with an entry on, Waiting while extended or before the open", () => {
  expect(readinessOf("FRESH", "WATCH")?.key).toBe("NOW");
  expect(readinessOf("TAP", undefined)?.key).toBe("NOW");
  expect(readinessOf("WAIT", "TRIGGERED")).toEqual({ key: "NOW", word: "Entry on" });
  expect(readinessOf("WAIT", "WATCH")?.key).toBe("WAIT");
  expect(readinessOf("PRE", undefined)?.key).toBe("WAIT");
  expect(readinessOf(undefined, "NONE")).toBeNull();
});
