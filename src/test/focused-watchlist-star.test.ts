import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*FOCUS_STAR_START*/")[1]?.split("/*FOCUS_STAR_END*/")[0];
if (!source) throw new Error("Focus watchlist toggle missing");
const toggle = new Function(`${source}; return toggleFocusWatchlist;`)() as (list: string[], symbol: string) => string[];

it("adds an All ticker to the end without changing existing watchlist order", () => {
  const original = ["SPY", "QQQ"];
  expect(toggle(original, "DJT")).toEqual(["SPY", "QQQ", "DJT"]);
  expect(original).toEqual(["SPY", "QQQ"]);
});
it("unstars a saved ticker without removing the other tickers", () => {
  expect(toggle(["SPY", "DJT", "QQQ"], "DJT")).toEqual(["SPY", "QQQ"]);
});
it("adds to an empty watchlist and toggles back without duplicates", () => {
  expect(toggle([], "DJT")).toEqual(["DJT"]);
  expect(toggle(toggle([], "DJT"), "DJT")).toEqual([]);
});