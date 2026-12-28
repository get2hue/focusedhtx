import { describe, expect, it } from "vitest";
import { combinedGroupRead } from "@/lib/trio";

describe("Combined group market read", () => {
  it("counts live gainers, decliners and flat tickers and names both extremes", () => {
    const read = combinedGroupRead(["IWM", "AVGO", "NVDA", "TSLA", "SPY"], {
      IWM: { pct: 0.01 }, AVGO: { pct: -0.49 }, NVDA: { pct: -1.42 }, TSLA: { pct: -2.88 }, SPY: { pct: 0 },
    });
    expect(read).toEqual({
      priced: 5, up: 1, down: 3, flat: 1,
      leader: { symbol: "IWM", pct: 0.01 },
      weakest: { symbol: "TSLA", pct: -2.88 },
    });
  });

  it("does not count an unloaded ticker as flat or an extreme", () => {
    const read = combinedGroupRead(["SPY", "QQQ", "IWM"], { SPY: { pct: -0.4 }, QQQ: { pct: null } });
    expect(read).toEqual({ priced: 1, up: 0, down: 1, flat: 0, leader: { symbol: "SPY", pct: -0.4 }, weakest: { symbol: "SPY", pct: -0.4 } });
  });

  it("has no market read before any selected ticker has prices", () => {
    expect(combinedGroupRead(["SPY"], {})).toEqual({ priced: 0, up: 0, down: 0, flat: 0, leader: null, weakest: null });
  });
});
