import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { cleanFocusedZoneList } from "@/lib/zone-prefs";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*FOCUSED_ZONE_VISIBILITY_START*/")[1]?.split("/*FOCUSED_ZONE_VISIBILITY_END*/")[0] ?? "";
type Choice = { defaultOn: boolean; overrides: Record<string, boolean> };
const { focusedZoneState, focusedZoneList, focusedZonesShown, setAllFocusedZones } = new Function(`${source}; return { focusedZoneState, focusedZoneList, focusedZonesShown, setAllFocusedZones };`)() as {
  focusedZoneState: (list: unknown) => Choice;
  focusedZoneList: (on: boolean, overrides: Record<string, boolean>) => string[];
  focusedZonesShown: (on: boolean, overrides: Record<string, boolean>, sym: string) => boolean;
  setAllFocusedZones: (on: boolean) => Choice;
};

describe("Focused zones", () => {
  it("defaults all tickers on, migrating old on-only lists", () => {
    for (const list of [null, [], ["SPY"]]) {
      const choice = focusedZoneState(cleanFocusedZoneList(list));
      for (const sym of ["SPY", "QQQ", "IWM", "AAPL"]) expect(focusedZonesShown(choice.defaultOn, choice.overrides, sym)).toBe(true);
    }
  });
  it("switches all charts off and on, including future tickers", () => {
    for (const on of [false, true]) {
      const choice = setAllFocusedZones(on);
      for (const sym of ["SPY", "QQQ", "IWM", "NVDA"]) expect(focusedZonesShown(choice.defaultOn, choice.overrides, sym)).toBe(on);
    }
  });
  it("round-trips global and individual choices through account cleaning", () => {
    for (const on of [false, true]) {
      const saved = cleanFocusedZoneList(focusedZoneList(on, { SPY: !on }));
      const restored = focusedZoneState(saved);
      expect(focusedZonesShown(restored.defaultOn, restored.overrides, "SPY")).toBe(!on);
      expect(focusedZonesShown(restored.defaultOn, restored.overrides, "QQQ")).toBe(on);
    }
  });
});
