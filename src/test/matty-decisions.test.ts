import { describe, expect, it } from "vitest";
import { exitRule, orderPlans, touchesNeeded, tradeBrief } from "@/lib/matty/brief";
import { viewOf } from "@/components/matty/shared";
import { MATTY_CONFIG } from "@/lib/matty/config";
import { noChase, scanTicker, type Level, type ScanResult, type Signal } from "@/lib/matty/engine";
import { needsFiveMinute, onBlindWatch } from "@/lib/matty/intraday";
import type { Bar } from "@/lib/potter/engine";

const sig = (over: Partial<Signal>): Signal => ({ ticker: "T", setup: "Box", tf: "D", status: "TRIGGERED", side: "Calls", trigger: 100, stop: 100, t1: 110, t2: null, premiumStop: MATTY_CONFIG.premiumStopSwing, touches: 3, reason: "", ...over }) as unknown as Signal;
const level = (low: number, high: number, tf: Level["tf"] = "D", major = true): Level => ({ tf, kind: "resistance", low, high, mid: (low + high) / 2, touches: major ? 3 : 1, lastTouch: 0, major });
const result = (ticker: string, price: number, over: { signals?: Signal[]; levels?: Level[]; above?: Level; below?: Level } = {}): ScanResult => ({
  signals: over.signals ?? [], levels: over.levels ?? [], thin: [],
  plan: { ticker, price, above: over.above ?? null, below: over.below ?? null, callsTarget: null, putsTarget: null, dayAtr: 2, status: { Box: null, "Gap Fill": null, "Get Money": null, "Blind Man": null } },
});

describe("Matty: already moved is not Watch", () => {
  it("lists a fired setup whose Target 1 is reached as already moved, never as a level to wait for", () => {
    const [s] = noChase([sig({})], 111);
    expect(s).toMatchObject({ status: "WATCH", late: true });
    expect(viewOf(s!, 111)).toBe("MISSED");
    expect(tradeBrief(s!, 111)).toMatchObject({ urgency: "LATE", word: "Already moved" });
  });
  it("keeps a plain Watch setup as Watch", () => {
    const s = sig({ status: "WATCH" });
    expect(viewOf(s, 97)).toBe("WATCH");
    expect(tradeBrief(s, 97).urgency).toBe("WATCH");
  });
});

describe("Matty: playbook checks and exit wording", () => {
  it("asks two touches of a Get Money trapped level and three of a box side or a major level", () => {
    expect(touchesNeeded("Get Money")).toBe(2);
    expect(touchesNeeded("Box")).toBe(3);
    expect(touchesNeeded("Blind Man")).toBe(3);
  });
  it("words one exit per setup from the signal's own stop", () => {
    expect(exitRule(sig({ setup: "Get Money", tf: "W", side: "Puts", stop: 131.4 }))).toBe("a Weekly candle closes above 131.40, the huge candle's extreme");
    expect(exitRule(sig({ setup: "Box", tf: "4H", side: "Calls", stop: 110 }))).toBe("a 4H candle closes back inside the box, below 110.00");
    expect(exitRule(sig({ setup: "Blind Man", side: "Calls", stop: 98.7 }))).toContain("under 98.70");
  });
});

describe("Matty: Weekly boxes, Blind Man reach and the two-way plan order", () => {
  it("reads a Box on Weekly candles", () => {
    // Twenty-three weeks sideways between 100 and 110 with three bounces a side; each week is one moving day and four flat ones.
    const closes = [102, 105, 108, 109, 106, 103, 101, 102, 105, 108, 109, 106, 103, 101, 102, 105, 108, 109, 106, 103, 101, 104, 105];
    const monday = Date.UTC(2026, 5, 1, 13, 30) / 1000, daily: Bar[] = [];
    closes.forEach((c, w) => {
      const o = closes[w - 1] ?? c;
      for (let d = 0; d < 5; d++) daily.push(d === 0 ? { t: monday + w * 7 * 86400, o, h: Math.min(110, Math.max(o, c) + 1), l: Math.max(100, Math.min(o, c) - 1), c } : { t: monday + (w * 7 + d) * 86400, o: c, h: c, l: c, c });
    });
    const now = daily.at(-1)!.t + 3 * 86400;
    const box = scanTicker("T", daily, [], [], now).signals.find((s) => s.setup === "Box" && s.tf === "W");
    expect(box).toMatchObject({ confirmTf: "W", zoneLow: 100, zoneHigh: 110 });
  });
  it("downloads 5-minute candles within the fetch radius and gives a fresh price inside the watch radius", () => {
    // Daily ATR 2: the watch radius is 1 point, the download radius 3.
    const near = result("NEAR", 100.8, { levels: [level(99, 100)] }), mid = result("MID", 102.5, { levels: [level(99, 100)] }), far = result("FAR", 104, { levels: [level(99, 100)] });
    expect([onBlindWatch(near), onBlindWatch(mid), onBlindWatch(far)]).toEqual([true, false, false]);
    expect([needsFiveMinute(near), needsFiveMinute(mid), needsFiveMinute(far)]).toEqual([true, true, false]);
    // A minor level, or a 1H one, is not a level a sweep is read against.
    expect(onBlindWatch(result("MINOR", 100.8, { levels: [level(99, 100, "D", false)] }))).toBe(false);
  });
  it("lists the two-way plan closest to a decision first", () => {
    const ready = sig({ ticker: "RDY", status: "READY" }), fired = sig({ ticker: "FIR" }), late = sig({ ticker: "LATE", status: "WATCH", late: true });
    const rows = orderPlans([
      result("FAR", 100, { above: level(108, 109) }), result("LATE", 100, { signals: [late], above: level(104, 105) }), result("FIR", 100, { signals: [fired] }),
      result("CLOSE", 100, { below: level(99, 99.5) }), result("RDY", 100, { signals: [ready] }),
    ], (s) => !s.late);
    expect(rows.map((x) => x.r.plan.ticker)).toEqual(["RDY", "FIR", "CLOSE", "LATE", "FAR"]);
    expect(rows[2]!.near).toMatchObject({ side: "Puts", price: 99 });
  });
});
