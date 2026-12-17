import { describe, expect, it } from "vitest";
import { matchesTimeframe, selectedTimeframes, TIMEFRAMES } from "@/lib/matty/timeframe-filter";

describe("Matty timeframe selection", () => {
  it("All is the default and includes every available timeframe", () => {
    expect(TIMEFRAMES.every((tf) => matchesTimeframe(tf, []))).toBe(true);
  });
  it("the newest choice replaces the previous timeframe", () => {
    const selected = selectedTimeframes(["D", "4H"]);
    expect(TIMEFRAMES.filter((tf) => matchesTimeframe(tf, selected))).toEqual(["4H"]);
    expect(selectedTimeframes(["W", "D"])).toEqual(["D"]);
    // Gap Fill is the only 15m exception; 1H and 5m remain unavailable.
    expect(TIMEFRAMES).toEqual(["W", "D", "4H", "15m"]);
    expect(selectedTimeframes(["15m", "1H"])).toEqual(["15m"]);
    expect(selectedTimeframes(["1H", "5m"])).toEqual([]);
  });
  it("ignores invalid URL choices and defaults to All when none are valid", () => {
    expect(selectedTimeframes(["12H", "nope"])).toEqual([]);
    expect(matchesTimeframe("1H", selectedTimeframes(["nope"]))).toBe(true);
  });
});