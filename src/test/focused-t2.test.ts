import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*T2_SCOPE_START*/")[1]?.split("/*T2_SCOPE_END*/")[0];
if (!source) throw new Error("Focused T2 scope missing");
const { t2Allowed, t2Timeframes, t2InverseDefault, t2ResetVisible } = new Function(`${source}; return { t2Allowed, t2Timeframes, t2InverseDefault, t2ResetVisible };`)() as {
  t2Allowed: (view: string) => boolean;
  t2Timeframes: () => string[];
  t2InverseDefault: () => boolean;
  t2ResetVisible: (zoomOn: boolean) => boolean;
};
describe("Focused T2 comparison", () => {
  it("is available only in Focus and 3", () => {
    expect(t2Allowed("focus")).toBe(true);
    expect(t2Allowed("grid")).toBe(true);
    for (const view of ["mag7", "all", "etf", "foelydpot"]) expect(t2Allowed(view)).toBe(false);
  });
  it("uses the ticker's 2, 5 and 15 minute Focused series", () => {
    expect(t2Timeframes()).toEqual(["2m", "5m", "15m"]);
  });
  it("starts with inverse copies off", () => {
    expect(t2InverseDefault()).toBe(false);
  });
  it("shows Reset only after zoom is unlocked", () => {
    expect(t2ResetVisible(false)).toBe(false);
    expect(t2ResetVisible(true)).toBe(true);
  });
});
