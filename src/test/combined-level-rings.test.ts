import { expect, it } from "vitest";
import { combinedLevelRings } from "@/lib/combined-level-rings";
const levels = { PDH: 110, PDL: 90, PMH: 105, PML: 95 };
it("fills rings toward each level from the other side of its range", () => {
  const rings = combinedLevelRings(100, levels);
  expect(rings.map(r => r.name)).toEqual(["PDH", "PDL", "PMH", "PML"]);
  expect(rings.map(r => r.fill)).toEqual([0.5, 0.5, 0.5, 0.5]);
  expect(rings.map(r => r.pct)).toEqual([10, 10, 5, 5]);
});
it("shows full rings past highs and lows without implying entry confirmation", () => {
  expect(combinedLevelRings(111, levels)[0]).toMatchObject({ fill: 1, past: true });
  expect(combinedLevelRings(89, levels)[1]).toMatchObject({ fill: 1, past: true });
  expect(combinedLevelRings(110, levels)[0]).toMatchObject({ fill: 1, past: false });
});
it("does not invent missing levels", () => {
  expect(combinedLevelRings(100, { PDH: null, PDL: null, PMH: null, PML: null }).every(r => r.pct === null && r.fill === 0)).toBe(true);
});
