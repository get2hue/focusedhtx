import { expect, it } from "vitest";
import { watchPage } from "@/lib/elly/watch-page";

it("shows five watchlist tickers at a time without losing later matches", () => {
  const tickers = ["A", "B", "C", "D", "E", "F", "G"];
  expect(watchPage(tickers, 0)).toEqual(["A", "B", "C", "D", "E"]);
  expect(watchPage(tickers, 1)).toEqual(["F", "G"]);
});