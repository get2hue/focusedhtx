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
    // Only 4H and higher choices; old lower-timeframe selections are ignored.
    expect(TIMEFRAMES).toEqual(["M", "W", "D", "4H"]);
    expect(selectedTimeframes(["15m", "1H"])).toEqual([]);
    expect(selectedTimeframes(["1H", "5m"])).toEqual([]);
  });
  it("selects Monthly independently", () => {
    expect(selectedTimeframes(["M"])).toEqual(["M"]);
    expect(TIMEFRAMES.filter((tf) => matchesTimeframe(tf, ["M"]))).toEqual(["M"]);
  });
  it("ignores invalid URL choices and defaults to All when none are valid", () => {
    expect(selectedTimeframes(["12H", "nope"])).toEqual([]);
    expect(matchesTimeframe("1H", selectedTimeframes(["nope"]))).toBe(true);
  });
});