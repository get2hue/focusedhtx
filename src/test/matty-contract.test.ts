import { describe, expect, it } from "vitest";
import { contractTerm } from "@/lib/matty/contract";

const sig = (setup: "Box" | "Blind Man" | "Get Money", tf: "W" | "D" | "1H" | "5m", t1: number | null) => ({ setup, tf, trigger: 100, t1 });

describe("Matty contract length", () => {
  it("gives a far target three times the trading days it is away, in calendar days", () => {
    // Target 10 away at a 2-a-day range: 5 trading days, x3 = 15 trading days = 21 calendar days.
    const t = contractTerm(sig("Box", "D", 110), 100, 2);
    expect(t.tradingDays).toBe(5);
    expect(t.days).toBe(21);
  });
  it("never goes under the floor for the setup's timeframe", () => {
    expect(contractTerm(sig("Box", "D", 101), 100, 2).days).toBe(14);
    expect(contractTerm(sig("Get Money", "W", 101), 100, 2).days).toBe(30);
    expect(contractTerm(sig("Box", "1H", 101), 100, 2).days).toBe(5);
  });
  it("treats a Blind Man entry as a day trade whatever its level's timeframe", () => {
    expect(contractTerm(sig("Blind Man", "D", 101), 100, 2).days).toBe(5);
    expect(contractTerm(sig("Blind Man", "D", 100.5), 100, 5).days).toBe(5);
  });
  it("caps the length and falls back to the floor without a target", () => {
    expect(contractTerm(sig("Box", "D", 200), 100, 2).days).toBe(60);
    expect(contractTerm(sig("Box", "D", null), 100, 2).days).toBe(14);
  });
});
