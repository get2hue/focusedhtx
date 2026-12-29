import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { focusedLevelLights, focusedView } from "@/lib/trio";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*FOCUSED_LEVEL_LIGHTS_START*/")[1]?.split("/*FOCUSED_LEVEL_LIGHTS_END*/")[0] ?? "";
const inline = new Function(`${source}; return focusedLevelLights;`)() as typeof focusedLevelLights;
describe.each([["Focused", inline], ["Combined", focusedLevelLights]])("%s level lights", (_name, lights) => {
  const levels = { PMH: 105, PDH: 110, PML: 95, PDL: 90 };
  it("lights highs only on a confirmed close above them", () => {
    expect(lights(106, levels)).toEqual({ PMH: true, PDH: false, PML: false, PDL: false });
    expect(lights(111, levels).PDH).toBe(true);
  });
  it("lights lows only on a confirmed close below them", () => {
    expect(lights(94, levels)).toEqual({ PMH: false, PDH: false, PML: true, PDL: false });
    expect(lights(89, levels).PDL).toBe(true);
  });
  it("lights a level once a confirmed candle has closed across it today, either way (the user's SPY: opened under PDL, closed back over it)", () => {
    // Open 88 (under PDL 90), then closes 89, 91 (over PDL), 96 (over PML), 106 (over PMH).
    expect(lights([88, 89, 91, 96, 106], levels)).toEqual({ PMH: true, PDH: false, PML: true, PDL: true });
    // A dip that closed under PML and came back over it keeps PML lit.
    expect(lights([100, 94, 97], levels)).toEqual({ PMH: false, PDH: false, PML: true, PDL: false });
    // Never crossed and not beyond: nothing lit. A wick does not count, only closes.
    expect(Object.values(lights([100, 101, 99], levels))).not.toContain(true);
    // A gap that opens and stays above a high is lit with no cross.
    expect(lights([112, 113], levels)).toMatchObject({ PMH: true, PDH: true });
  });
  it("does not light missing levels, an equal close or no confirmed candle", () => {
    expect(Object.values(lights(null, levels))).not.toContain(true);
    expect(Object.values(lights(100, {}))).not.toContain(true);
    expect(lights(105, levels).PMH).toBe(false);
  });
});
it("ignores a forming 15-minute candle regardless of the displayed size", () => {
  const start = Date.parse("2026-12-18T14:30:00Z") / 1000;
  const bars = [100, 101, 102, 110].map((c, i) => ({ t: start + i * 300, o: c, h: c + 1, l: c - 1, c }));
  for (const size of [5, 10, 15, 30, 60]) {
    expect(focusedView(bars, [], size, [], start + 1200).confirmedClose).toBe(102);
  }
});