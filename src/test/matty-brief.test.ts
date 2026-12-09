import { describe, expect, it } from "vitest";
import { tradeBrief } from "@/lib/matty/brief";
import { MATTY_CONFIG } from "@/lib/matty/config";

const puts = (status: "TRIGGERED" | "READY" | "WATCH" = "TRIGGERED") => ({ setup: "Box" as const, status, side: "Puts" as const, trigger: 100, stop: 100, t1: 90, premiumStop: MATTY_CONFIG.premiumStopSwing });

describe("Matty trade brief", () => {
  it("calls a fired trade early, moving or late by how much of the way to Target 1 is done", () => {
    // Puts from 100 to a target at 90: 99 is a tenth of the way, 95 half, 92 four fifths.
    expect(tradeBrief(puts(), 99).urgency).toBe("NOW");
    expect(tradeBrief(puts(), 95).urgency).toBe("MOVING");
    expect(tradeBrief(puts(), 92).urgency).toBe("LATE");
    expect(tradeBrief(puts(), 95).progress).toBeCloseTo(0.5, 6);
    expect(tradeBrief(puts(), 95).sincePct).toBeCloseTo(5, 6);
  });
  it("warns when price is back through the stop level", () => {
    const b = tradeBrief(puts(), 101);
    expect(b.urgency).toBe("STOP");
    expect(b.toStopPct).toBeLessThan(0);
  });
  it("mirrors for Calls", () => {
    const calls = { ...puts(), side: "Calls" as const, t1: 110 };
    expect(tradeBrief(calls, 101).urgency).toBe("NOW");
    expect(tradeBrief(calls, 108).urgency).toBe("LATE");
    expect(tradeBrief(calls, 99).urgency).toBe("STOP");
  });
  it("never calls a Ready or Watch setup an entry", () => {
    expect(tradeBrief(puts("READY"), 100.2).urgency).toBe("READY");
    expect(tradeBrief(puts("WATCH"), 104).urgency).toBe("WATCH");
    expect(tradeBrief(puts("READY"), 100.2).sincePct).toBeNull();
  });
  it("reads swing or day trade from the premium stop the playbook gives it", () => {
    expect(tradeBrief(puts(), 99).horizon).toBe("Swing trade");
    expect(tradeBrief({ ...puts(), premiumStop: MATTY_CONFIG.premiumStopDay }, 99).horizon).toBe("Day trade");
  });
});
