import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sizePosition } from "@/lib/calculator";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*FOCUS_SIZING_START*/")[1]?.split("/*FOCUS_SIZING_END*/")[0];
if (!source) throw new Error("Focus sizing helper missing");

type Inputs = { balance: string; cost: string; allocation: string; target: string; days: string };
const helpers = new Function(`${source}; return { focusSizingInputs, focusPositionSizing, focusSizingMoney, focusSizingFolded, focusWatchFolded, focusSideDocked };`)() as {
  focusWatchFolded: (settings: { watchFolded?: boolean }) => boolean;
  focusSideDocked: (settings: { view?: string; watchFolded?: boolean; sizingFolded?: boolean }) => boolean;
  focusSizingInputs: (saved: unknown) => Inputs;
  focusPositionSizing: (inputs: Inputs) => { contracts: number; deployed: number };
  focusSizingMoney: (n: number) => string;
  focusSizingFolded: (settings: { sizingFolded?: boolean }) => boolean;
};

describe("Focused position sizing", () => {
  it("shows 20 contracts and $1,000 deployed for a $1,000 balance and $50 contract cost", () => {
    const inputs = helpers.focusSizingInputs({ balance: "1000", cost: "50", allocation: "100" });
    const sizing = helpers.focusPositionSizing(inputs);
    expect(sizing).toEqual({ contracts: 20, deployed: 1000 });
    expect(helpers.focusSizingMoney(sizing.deployed)).toBe("$1,000.00");
  });

  it("uses the same allocation and whole-contract formula as the Calculator", () => {
    const inputs = helpers.focusSizingInputs({ balance: "10000", cost: "65", allocation: "50" });
    expect(helpers.focusPositionSizing(inputs)).toEqual({
      contracts: sizePosition({ balance: 10000, contractCost: 65, allocationPct: 50, targetPct: 30 }).contracts,
      deployed: sizePosition({ balance: 10000, contractCost: 65, allocationPct: 50, targetPct: 30 }).deployed,
    });
  });

  it("keeps the Calculator defaults and ignores malformed saved values", () => {
    const inputs = helpers.focusSizingInputs({ balance: 5000, cost: null });
    expect(inputs).toEqual({ balance: "10000", cost: "65", allocation: "100", target: "30", days: "10" });
    expect(helpers.focusPositionSizing(inputs)).toEqual({ contracts: 153, deployed: 9945 });
  });

  it("starts the sizing card folded and keeps the choice the user last made", () => {
    expect(helpers.focusSizingFolded({})).toBe(true);
    expect(helpers.focusSizingFolded({ sizingFolded: true })).toBe(true);
    expect(helpers.focusSizingFolded({ sizingFolded: false })).toBe(false);
  });

  it("keeps the watchlist open until the user folds it, and frees the side column only when both cards are folded on Focus", () => {
    expect(helpers.focusWatchFolded({})).toBe(false);
    expect(helpers.focusWatchFolded({ watchFolded: true })).toBe(true);
    expect(helpers.focusSideDocked({ view: "focus", watchFolded: true })).toBe(true);
    expect(helpers.focusSideDocked({ view: "focus", watchFolded: true, sizingFolded: false })).toBe(false);
    expect(helpers.focusSideDocked({ view: "focus" })).toBe(false);
    expect(helpers.focusSideDocked({ view: "all", watchFolded: true })).toBe(false);
  });
});
