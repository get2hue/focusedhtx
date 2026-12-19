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