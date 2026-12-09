import { expect, it } from "vitest";
import { filterMovers } from "@/lib/elly/mover-filters";
import type { Gap } from "@/lib/elly/gaps";
const gap = (symbol: string, gapPct: number, price: number): Gap => ({ symbol, gapPct, price, name: symbol, prev: 100, pm: 101, sincePct: 0, line: [100, price], lt: [34200, 34500], pmCount: 0, at: 34500, open: 34200, yHi: 102, yLo: 98, pmHi: 103, pmLo: 97 });
const gaps = [gap("AAPL", 1, 104), gap("MSFT", 0.99, 103), gap("NVDA", -1, 96)];
const exact = Object.fromEntries(gaps.map((g) => [g.symbol, { pdh: 102, pdl: 98 }]));
it("Gaps includes a 1% gap but excludes 0.99%", () => {
  expect(filterMovers(gaps, [], exact, "GAPS", "LONG", "ALL", "GAP").map((m) => m.symbol)).toEqual(["AAPL"]);
});
it("Levels lists bullish prices above PDH and bearish prices below PDL", () => {
  expect(filterMovers(gaps, [], exact, "LEVELS", "LONG", "ALL", "MOVE").map((m) => m.symbol)).toEqual(["AAPL", "MSFT"]);
  expect(filterMovers(gaps, [], exact, "LEVELS", "SHORT", "ALL", "MOVE").map((m) => m.symbol)).toEqual(["NVDA"]);
});
it("Breaks never promotes an unconfirmed gap or level ticker", () => {
  expect(filterMovers(gaps, [], exact, "BREAKS", "LONG", "ALL", "SCORE")).toEqual([]);
});
it("company-size filtering uses the shared classification", () => {
  expect(filterMovers(gaps, [], exact, "LEVELS", "LONG", "SMALL", "MOVE")).toEqual([]);
});