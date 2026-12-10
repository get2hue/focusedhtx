import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");

it("includes AVGO with the existing Mag 7 for both price downloads and visible charts", () => {
  const lists = html.slice(html.indexOf("  const CORE_SYMBOLS"), html.indexOf("  const LIST_SYMBOLS"));
  const functions = html.slice(html.indexOf("  function activeSymbols()"), html.indexOf("  /*CHART_VIEW_START*/"));
  const getSymbols = new Function("settings", `${lists}\n${functions}\nreturn { active: activeSymbols(), visible: viewSymbols(), pinned: PINNED_SYMBOLS };`) as
    (settings: { view: string }) => { active: string[]; visible: string[]; pinned: string[] };
  const symbols = getSymbols({ view: "mag7" });
  expect(symbols.visible).toEqual(["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "AVGO"]);
  expect(symbols.active).toEqual(symbols.visible);
  expect(symbols.pinned).toContain("AVGO");
  expect(getSymbols({ view: "grid" }).visible).toEqual(["SPY", "QQQ", "IWM"]);
});