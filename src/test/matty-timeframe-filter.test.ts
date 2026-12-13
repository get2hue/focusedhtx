import { describe, expect, it } from "vitest";
import { matchesTimeframe, selectedTimeframes, TIMEFRAMES } from "@/lib/matty/timeframe-filter";

describe("Matty timeframe selection", () => {
  it("All is the default and includes every available timeframe", () => {
    expect(TIMEFRAMES.every((tf) => matchesTimeframe(tf, []))).toBe(true);
  });
  it("shows only chosen setup timeframes, including multiple choices", () => {
    const selected = selectedTimeframes(["D", "4H"]);
    expect(TIMEFRAMES.filter((tf) => matchesTimeframe(tf, selected))).toEqual(["D", "4H"]);
  });
  it("ignores invalid URL choices and defaults to All when none are valid", () => {
    expect(selectedTimeframes(["12H", "nope"])).toEqual([]);
    expect(matchesTimeframe("1H", selectedTimeframes(["nope"]))).toBe(true);
  });
});