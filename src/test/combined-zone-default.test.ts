import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { combinedZonesOff, cleanZoneList } from "@/lib/zone-prefs";

describe("Combined-only zone defaults", () => {
  it("defaults every ticker on, including old on-only preferences", () => {
    for (const saved of [null, [], ["SPY"]]) {
      expect(combinedZonesOff(saved).includes("SPY")).toBe(false);
      expect(combinedZonesOff(saved).includes("QQQ")).toBe(false);
    }
  });
  it("retains explicit off choices but defaults new tickers on", () => {
    const off = combinedZonesOff(["*", "SPY", "SPY", "invalid!"]);
    expect(off).toEqual(["SPY"]);
    expect(off.includes("QQQ")).toBe(false);
  });
  it("leaves standalone Focused's on-only list unchanged", () => {
    expect(cleanZoneList([])).toEqual([]);
    expect(cleanZoneList(["*", "SPY"])).toEqual(["SPY"]);
  });
});