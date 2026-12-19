import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*T2_SCOPE_START*/")[1]?.split("/*T2_SCOPE_END*/")[0];
if (!source) throw new Error("Focused T2 scope missing");
const { t2Allowed, t2Timeframes, t2InverseDefault, t2ResetVisible, t2FastChoices, t2FastOf, t2WideDefault, t2SlotShown } = new Function(`${source}; return { t2Allowed, t2Timeframes, t2InverseDefault, t2ResetVisible, t2FastChoices, t2FastOf, t2WideDefault, t2SlotShown };`)() as {
  t2FastChoices: () => string[];
  t2FastOf: (saved: unknown) => string;
  t2WideDefault: () => boolean;
  t2SlotShown: (tf: string, wide: boolean) => boolean;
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
  it("offers 2 and 3 minute candles on the first chart, 2 minute unless 3 was picked", () => {
    expect(t2FastChoices()).toEqual(["2m", "3m"]);
    expect(t2FastOf(undefined)).toBe("2m");
    expect(t2FastOf("3m")).toBe("3m");
    expect(t2FastOf("5m")).toBe("2m");
  });
  it("starts with the three charts on one line; wide is a choice", () => {
    expect(t2WideDefault()).toBe(false);
  });
  it("shows the 15 minute chart only in wide", () => {
    expect(["2m", "3m", "5m", "15m"].filter(tf => t2SlotShown(tf, false))).toEqual(["2m", "3m", "5m"]);
    expect(t2SlotShown("15m", true)).toBe(true);
  });
});
