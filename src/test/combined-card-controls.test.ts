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