import { describe, expect, it } from "vitest";
import { sortCombinedTickers } from "@/lib/trio";

describe("Combined Leading card sort", () => {
  const reads = {
    SPY: { pct: 0.5 },
    QQQ: { pct: 2.4 },
    IWM: { pct: -0.2 },
    AMD: { pct: -0.8 },
    MSFT: { pct: null },
  };

  it("puts the biggest daily percentage gain first, then smaller gains and declines", () => {
    expect(sortCombinedTickers(["SPY", "QQQ", "IWM", "AMD"], reads, "leading")).toEqual(["QQQ", "SPY", "IWM", "AMD"]);
  });

  it("keeps loading tickers last and preserves their added order", () => {
    expect(sortCombinedTickers(["MSFT", "SPY", "QQQ", "NVDA"], reads, "leading")).toEqual(["QQQ", "SPY", "MSFT", "NVDA"]);
  });

  it("keeps added order when Leading is off and when live moves are tied", () => {
    const added = ["SPY", "QQQ", "IWM"];
    expect(sortCombinedTickers(added, reads, "added")).toEqual(added);
    expect(sortCombinedTickers(added, { SPY: { pct: 1 }, QQQ: { pct: 1 }, IWM: { pct: 1 } }, "leading")).toEqual(added);
    expect(added).toEqual(["SPY", "QQQ", "IWM"]);
  });
});

it("brings a tapped ticker's entire chart row first without changing the other rows' order", async () => {
  const { bringTickerFirst } = await import("@/lib/trio");
  expect(bringTickerFirst(["SPY", "IWM", "MSTR"], "MSTR")).toEqual(["MSTR", "SPY", "IWM"]);
  expect(bringTickerFirst(["SPY", "IWM"], "ABSENT")).toEqual(["SPY", "IWM"]);
});
