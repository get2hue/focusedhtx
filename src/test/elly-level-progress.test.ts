import { describe, expect, it } from "vitest";
import { levelProgress } from "@/lib/elly/level-progress";

const L = { PDL: 90, PML: 95, PMH: 105, PDH: 110 };
describe("watchlist level pill", () => {
  it("is full only once the price is through every level on its side", () => {
    expect(levelProgress(112, L, "LONG")).toMatchObject({ done: true, fill: 1, level: "PDH" });
    expect(levelProgress(108, L, "LONG")).toMatchObject({ done: false, level: "PDH" });
    expect(levelProgress(88, L, "SHORT")).toMatchObject({ done: true, fill: 1, level: "PDL", long: false });
  });
  it("names the next level in the way and fills by the price's place between the levels", () => {
    const calls = levelProgress(100, L, "LONG")!;
    expect(calls).toMatchObject({ level: "PMH", fill: 0.5 });
    expect(calls.pct).toBeCloseTo(5);
    expect(levelProgress(93, L, "SHORT")).toMatchObject({ level: "PDL", fill: 0.85 });
  });
  it("with no side picks the nearer one, and needs a high and a low", () => {
    expect(levelProgress(104, L, null)?.long).toBe(true);
    expect(levelProgress(96, L, null)?.long).toBe(false);
    expect(levelProgress(100, { PDH: 110, PMH: null, PDL: null, PML: null }, "LONG")).toBeNull();
  });
});
