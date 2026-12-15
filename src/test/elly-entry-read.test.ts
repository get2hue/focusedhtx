import { describe, expect, it } from "vitest";
import { entryRead, type OpenTrade } from "@/lib/elly/live";

// Calls in at 100, stop 99, Target 1 at 102; the entry fired at t = 0.
const trade = (price: number, minutesLater: number, extra: OpenTrade["alerts"] = []): OpenTrade => ({
  state: "TRIGGERED", price, updated: minutesLater * 60,
  plan: { dir: "LONG", entry: 100, stop: 99, t1: 102 },
  alerts: [{ kind: "TRIGGER", t: 0 }, ...extra],
});

describe("entryRead: is the open entry still enterable", () => {
  it("is enterable while young and near its entry price", () => {
    const r = entryRead(trade(100.2, 10));
    expect(r?.late).toBeNull();
    expect(r?.ranPct).toBeCloseTo(10);
    expect(r?.ageMin).toBe(10);
  });
  it("is too late once price has covered more than 35% of the way to Target 1", () => {
    expect(entryRead(trade(100.6, 5))?.late).toBeNull();
    expect(entryRead(trade(100.8, 5))?.late).toBe("RAN");
  });
  it("is too late more than 30 minutes after the entry", () => {
    expect(entryRead(trade(100.1, 30))?.late).toBeNull();
    expect(entryRead(trade(100.1, 35))?.late).toBe("OLD");
  });
  it("is too late once Target 1 was reached, even if price came back", () => {
    expect(entryRead(trade(100.1, 10, [{ kind: "TARGET1", t: 300 }]))?.late).toBe("T1");
  });
  it("a price better than the entry is still enterable", () => {
    const r = entryRead(trade(99.6, 10));
    expect(r?.late).toBeNull();
    expect(r?.ranPct).toBeLessThan(0);
  });
  it("puts measure the run downward", () => {
    const put: OpenTrade = { state: "TRIGGERED", price: 99.2, updated: 300, plan: { dir: "SHORT", entry: 100, stop: 101, t1: 98 }, alerts: [{ kind: "TRIGGER", t: 0 }] };
    expect(entryRead(put)?.late).toBe("RAN");
  });
  it("reads nothing when no trade is open", () => {
    expect(entryRead({ ...trade(100, 1), state: "WATCH" })).toBeNull();
  });
});
