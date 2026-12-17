import { describe, expect, it } from "vitest";
import { entryRead, readyRead, type OpenTrade, type ReadyChart } from "@/lib/elly/live";

// Calls in at 100, stop 99, Target 1 at 102; the entry fired at t = 0.
// 10:00 ET on Monday 1 June 2026.
const T0 = Date.UTC(2026, 5, 1, 14, 0) / 1000;
const trade = (price: number, minutesLater: number, extra: OpenTrade["alerts"] = [], t0 = T0): OpenTrade => ({
  state: "TRIGGERED", price, updated: t0 + minutesLater * 60,
  plan: { dir: "LONG", entry: 100, stop: 99, t1: 102 },
  alerts: [...extra, { kind: "TRIGGER", t: t0, dir: "LONG" }],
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
  it("is too late more than 60 minutes after the entry", () => {
    expect(entryRead(trade(100.1, 60))?.late).toBeNull();
    expect(entryRead(trade(100.1, 65))?.late).toBe("OLD");
  });
  it("is too late once Target 1 was reached, even if price came back", () => {
    expect(entryRead(trade(100.1, 10, [{ kind: "TARGET1", t: T0 + 300 }]))?.late).toBe("T1");
  });
  it("a price better than the entry is still enterable", () => {
    const r = entryRead(trade(99.6, 10));
    expect(r?.late).toBeNull();
    expect(r?.ranPct).toBeLessThan(0);
  });
  it("puts measure the run downward", () => {
    const put: OpenTrade = { state: "TRIGGERED", price: 99.2, updated: T0 + 300, plan: { dir: "SHORT", entry: 100, stop: 101, t1: 98 }, alerts: [{ kind: "TRIGGER", t: T0, dir: "SHORT" }] };
    expect(entryRead(put)?.late).toBe("RAN");
  });
  it("is not enterable once the newest price is back behind yesterday's level or the premarket level", () => {
    const levels = { PMH: 99.5, PML: 98, PDH: 99.8, PDL: 97 };
    expect(entryRead({ ...trade(100.1, 5), levels })?.late).toBeNull();
    expect(entryRead({ ...trade(99.7, 5), levels })?.late).toBe("BACK");
    const put: OpenTrade = { state: "TRIGGERED", price: 108.11, updated: T0 + 900, plan: { dir: "SHORT", entry: 107.5, stop: 108.3, t1: 106.48 }, alerts: [{ kind: "TRIGGER", t: T0, dir: "SHORT" }], levels: { PMH: 109.2, PML: 108.75, PDH: 110.41, PDL: 108.05 } };
    expect(entryRead(put)?.late).toBe("BACK");
  });
  it("reads nothing when no trade is open", () => {
    expect(entryRead({ ...trade(100, 1), state: "WATCH" })).toBeNull();
  });
});

// Calls: yesterday's high 100, premarket high 101, price pulling back to the 8 EMA above both.
const chart = (over: Partial<ReadyChart> = {}): ReadyChart => ({
  state: "READY", dir: "LONG", price: 102, premarket: false, stopOuts: 0, ema8: 101.9,
  levels: { PDH: 100, PDL: 95, PMH: 101, PML: 97 }, broken: { name: "PMH", price: 101 }, hod: 103, lod: 99, updated: T0, alerts: [], ...over,
});
describe("readyRead: only the chart's own pullbacks are Get ready", () => {
  it("lists a READY chart holding beyond both levels, watching the nearer pullback point", () => {
    expect(readyRead(chart())).toMatchObject({ dir: "LONG", watch: "EMA", at: 101.9, t1: 103 });
    expect(readyRead(chart({ price: 101.1, ema8: 101.6 }))).toMatchObject({ watch: "LEVEL", name: "PMH", at: 101 });
  });
  it("drops a chart that is not READY, is premarket, or already stopped out", () => {
    expect(readyRead(chart({ state: "WATCH" }))).toBeNull();
    expect(readyRead(chart({ state: "TRIGGERED" }))).toBeNull();
    expect(readyRead(chart({ premarket: true }))).toBeNull();
    expect(readyRead(chart({ stopOuts: 1 }))).toBeNull();
  });
  it("drops a price back inside yesterday's range or the premarket range", () => {
    expect(readyRead(chart({ price: 100.9 }))).toBeNull();
    expect(readyRead(chart({ price: 99.5 }))).toBeNull();
    expect(readyRead(chart({ dir: "SHORT", price: 96 }))).toBeNull();
    expect(readyRead(chart({ dir: "SHORT", price: 94.5, ema8: 94.6, lod: 94, broken: { name: "PDL", price: 95 } }))?.t1).toBe(94);
  });
});
it("an entry whose price is at or through its stop is not enterable", () => {
  expect(entryRead(trade(98.9, 1))?.late).toBe("STOP");
});

describe("the day's first two entries each way are setups", () => {
  it("a second entry the same way is an enterable re-entry, a third is not", () => {
    const first = [{ kind: "TRIGGER", t: T0 - 3600, dir: "LONG" }, { kind: "STOPPED", t: T0 - 1800, dir: "LONG" }];
    expect(entryRead(trade(100.1, 5, first))).toMatchObject({ late: null, nth: 2 });
    expect(entryRead(trade(100.1, 5))?.nth).toBe(1);
    expect(entryRead(trade(100.1, 5, [{ kind: "TRIGGER", t: T0 - 7200, dir: "LONG" }, ...first]))?.late).toBe("AGAIN");
    // An earlier trade the other way does not count against it.
    expect(entryRead(trade(100.1, 5, [{ kind: "TRIGGER", t: T0 - 3600, dir: "SHORT" }]))?.late).toBeNull();
  });
  it("a ticker entered twice this way today is not Get ready again", () => {
    expect(readyRead(chart({ alerts: [{ kind: "TRIGGER", dir: "LONG" }] }))).not.toBeNull();
    expect(readyRead(chart({ alerts: [{ kind: "TRIGGER", dir: "LONG" }, { kind: "TRIGGER", dir: "LONG" }] }))).toBeNull();
    expect(readyRead(chart({ alerts: [{ kind: "TRIGGER", dir: "SHORT" }] }))).not.toBeNull();
  });
  it("a pullback with the price already on the day's high has no room to Target 1 and is not Get ready", () => {
    expect(readyRead(chart({ hod: 102.1 }))).toBeNull();
    expect(readyRead(chart({ hod: 102.2 }))).not.toBeNull();
  });
  it("nothing is an entry or a setup from 15:45 ET", () => {
    const late = Date.UTC(2026, 5, 1, 19, 50) / 1000; // 15:50 ET
    expect(entryRead(trade(100.1, 0, [], late))?.late).toBe("EOD");
    expect(readyRead(chart({ updated: late }))).toBeNull();
    expect(readyRead(chart({ updated: late - 600 }))).not.toBeNull();
  });
  it("after the close the day's record still lists a ticker that ended at its pullback with no entry", () => {
    const late = Date.UTC(2026, 5, 1, 19, 55) / 1000; // 15:55 ET, the last bar
    expect(readyRead(chart({ updated: late }), true)).toMatchObject({ dir: "LONG" });
    expect(readyRead(chart({ updated: late, alerts: [{ kind: "TRIGGER", dir: "LONG" }, { kind: "TRIGGER", dir: "LONG" }] }), true)).toBeNull();
  });
});
