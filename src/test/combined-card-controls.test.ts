import { describe, expect, it } from "vitest";
import { addCombinedTicker, combinedCardSizes, toggleWatchStar, type Sizes } from "@/lib/trio";

describe("Combined card controls", () => {
  it("keeps five tickers and removes the first added on a sixth addition", () => {
    let list: string[] = [];
    for (const symbol of ["SPY", "QQQ", "IWM", "AAPL", "MSFT", "NVDA"]) list = addCombinedTicker(list, symbol, true);
    expect(list).toEqual(["NVDA", "MSFT", "AAPL", "IWM", "QQQ"]);
  });
  it("re-adding a ticker does not change which ticker was first added", () => {
    const list = ["MSFT", "AAPL", "IWM", "QQQ", "SPY"];
    expect(addCombinedTicker(addCombinedTicker(list, "SPY", true), "NVDA", true)).toEqual(["NVDA", "MSFT", "AAPL", "IWM", "QQQ"]);
  });
  it("a typed ticker goes on top and the ticker that led moves to second", () => {
    expect(addCombinedTicker(["UNH", "AVGO", "NVDA", "TSLA", "SPY"], "AMD", true, "UNH")).toEqual(["AMD", "UNH", "AVGO", "NVDA", "TSLA"]);
    expect(addCombinedTicker(["UNH", "AVGO", "NVDA", "TSLA", "SPY"], "AMD", true, "TSLA")).toEqual(["AMD", "TSLA", "UNH", "AVGO", "NVDA"]);
    expect(addCombinedTicker(["UNH", "AVGO"], "AMD", true, "AVGO")).toEqual(["AMD", "AVGO", "UNH"]);
  });
  it("WL holds ten starred tickers and an eleventh replaces the oldest", () => {
    let favs: string[] = [];
    for (const symbol of ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]) favs = toggleWatchStar(favs, symbol);
    expect(favs).toHaveLength(10);
    expect(toggleWatchStar(favs, "K")).toEqual(["B", "C", "D", "E", "F", "G", "H", "I", "J", "K"]);
    expect(toggleWatchStar(favs, "C")).not.toContain("C");
  });
  it("allows more than five when the cap is off", () => {
    expect(addCombinedTicker(["MSFT", "AAPL", "IWM", "QQQ", "SPY"], "NVDA", false)).toHaveLength(6);
  });
  it("uses independent sizes only when individual mode is on", () => {
    const shared: Sizes = { focused: 15, elly: 10, potter: 30 };
    const own: Sizes = { ...shared, focused: 5 };
    expect(combinedCardSizes(shared, true, own)).toEqual({ focused: 5, elly: 10, potter: 30 });
    expect(combinedCardSizes(shared, true)).toEqual(shared);
    expect(combinedCardSizes(shared, false, own)).toEqual(shared);
    expect(shared.focused).toBe(15);
  });
});