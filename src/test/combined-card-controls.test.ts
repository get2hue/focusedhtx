import { describe, expect, it } from "vitest";
import { addCombinedTicker, combinedCardSizes, type Sizes } from "@/lib/trio";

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
  it("a typed ticker takes the place of the ticker at the top when the capped list is full", () => {
    expect(addCombinedTicker(["UNH", "AVGO", "NVDA", "TSLA", "SPY"], "AMD", true, "UNH")).toEqual(["AMD", "AVGO", "NVDA", "TSLA", "SPY"]);
    expect(addCombinedTicker(["UNH", "AVGO", "NVDA", "TSLA", "SPY"], "AMD", true, "TSLA")).toEqual(["AMD", "UNH", "AVGO", "NVDA", "SPY"]);
  });
  it("under five tickers a typed ticker is added on top and nothing is removed", () => {
    expect(addCombinedTicker(["UNH", "AVGO"], "AMD", true, "UNH")).toEqual(["AMD", "UNH", "AVGO"]);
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