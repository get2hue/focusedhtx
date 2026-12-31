import { describe, expect, it } from "vitest";
import { aggregate, analyzeTf, canReplaceNested, applyHourlyEntries, rankSignals, scanTicker, type Signal, type TfBar } from "@/lib/potter/engine";
import { POTTER_CONFIG } from "@/lib/potter/config";
import { swingLadder, swingStage, SWING_STAGES } from "@/lib/potter/swing";

// Clear down move, then a consolidation with only one top bounce.
const fresh = (): TfBar[] => {
  const prices = [...Array<number>(30).fill(120), 119, 114, 109, 104, 100, 100.4, 100.8, 100.2, 100.6, 100.1, 100.3, 100.5];
  return prices.map((c, i) => { const o = prices[i - 1] ?? c; return { t: i * 3600, end: (i + 1) * 3600, o, c, h: Math.max(o, c) + 0.05, l: Math.min(o, c) - 0.05 }; });
};
const base = (): Signal => analyzeTf("TEST", "W", fresh(), 103.8).signal!;

describe("Potter Weekly and 24H playbook ranges", () => {
  it.each(["W", "24H"] as const)("lists a qualifying %s range without requiring two bounces, but only fires on the hourly close", (tf) => {
    const a = analyzeTf("TEST", tf, fresh(), 103.8);
    expect(a.box).not.toBeNull();
    expect(Math.min(a.box!.topTouches, a.box!.floorTouches)).toBeLessThan(2);
    expect(a.signal?.flags.some((f) => f.startsWith("Range — unproven walls"))).toBe(true);
    expect(a.signal?.status).toBe("WATCH");
    expect(canReplaceNested(a.box!, POTTER_CONFIG, tf)).toBe(false);
    const wall = a.box!.top;
    const hours = (cs: number[]): TfBar[] => cs.map((c, i) => ({ t: i * 3600, end: (i + 1) * 3600, o: c, c, h: c + 0.02, l: c - 0.02 }));
    applyHourlyEntries("TEST", [a], hours([wall - 0.2, wall + 0.2]), wall + 0.2);
    expect(a.signal).toMatchObject({ status: "TRIGGERED", triggerTf: "1H", firedAt: 7200 });
    applyHourlyEntries("TEST", [a], hours([wall - 0.2, wall + 0.2, wall + 0.3]), wall + 0.3);
    expect(a.signal?.status).not.toBe("TRIGGERED");
  });
  it.each(["W", "24H"] as const)("still requires a clear move and untouched space on %s", (tf) => {
    const flat = fresh().map((b) => ({ ...b, o: 100, c: 100, h: 100.1, l: 99.9 }));
    expect(analyzeTf("TEST", tf, flat, 100).signal).toBeNull();
    const a = analyzeTf("TEST", tf, fresh(), 103.8), box = a.box!;
    box.impulse = { ...box.impulse!, filled: 1 };
    expect(analyzeTf("TEST", tf, fresh(), 103.8, POTTER_CONFIG, { box, structures: [box] }).signal).toBeNull();
  });
  it("keeps the three-candle swing consolidation minimum and six on other sizes", () => {
    expect(POTTER_CONFIG.minBoxBarsByTf).toEqual({ W: 3, "24H": 3 });
    expect(POTTER_CONFIG.minBoxBars).toBe(6);
    for (const tf of ["W", "24H"] as const) expect(analyzeTf("TEST", tf, fresh().slice(0, 36), 100).signal).toBeNull();
  });
  it("ranks Weekly above shorter setups and with-swing above against-swing", () => {
    const w = { ...base(), flags: [] }, h: Signal = { ...w, tf: "2H", ticker: "B" };
    expect(rankSignals([h, w]).map((s) => s.tf)).toEqual(["W", "2H"]);
    expect(rankSignals([{ ...h, ticker: "D", flags: ["Against the Weekly setup"] }, h, { ...h, ticker: "C", flags: ["With the Weekly setup"] }]).map((s) => s.ticker)).toEqual(["C", "B", "D"]);
  });
});

describe("Potter hourly-only swing board", () => {
  it("has only Fired, Ready and Watch, and never lists end-of-day reads", () => {
    expect(SWING_STAGES).toEqual(["FIRED", "READY", "WATCH"]);
    const s = base();
    expect(swingStage(s)).toBe("WATCH");
    const legacy = { signals: [], byTf: [], summary: {} as never, swing: [{ ...s, swing: { phase: "CLOSED", closeAt: 123 } }] };
    expect(swingLadder([legacy])).toEqual([]);
  });
  it("orders fresh hourly entries first, then Ready, then Watch nearest the wall, one row per ticker/timeframe", () => {
    const sig = (ticker: string, over: Partial<Signal>): Signal => ({ ...base(), ticker, ...over });
    const rows = swingLadder([{ byTf: [], summary: {} as never, signals: [
      sig("FAR", { trigger: 102, live: 99 }), sig("NEAR", { trigger: 102, live: 101.8 }),
      sig("RDY", { status: "READY", trigger: 102, live: 102.5 }), sig("FIRE", { status: "TRIGGERED", stop: 102, live: 103 }),
      sig("SHORT", { tf: "4H", status: "TRIGGERED" }), sig("FIRE", { status: "WATCH" }),
    ] }]);
    expect(rows.map((r) => r.s.ticker)).toEqual(["FIRE", "RDY", "NEAR", "FAR"]);
    expect(rows.find((r) => r.s.ticker === "NEAR")!.awayPct).toBeCloseTo(0.196, 2);
  });
  it("does not treat a still-open 24H candle as closed at 15:30 or create a separate daily entry list", () => {
    const start = Date.UTC(2026, 5, 10, 8) / 1000;
    const hourly = Array.from({ length: 13 }, (_, i) => ({ t: start + i * 3600, o: 100, c: 101, h: 102, l: 99 }));
    const now = Date.UTC(2026, 5, 10, 19, 30) / 1000;
    const result = scanTicker("TEST", hourly, [], now, "Range", POTTER_CONFIG, ["24H"]);
    expect(aggregate(hourly, "24H").some((b) => b.end > now)).toBe(true);
    expect(result.byTf[0]!.bars).toEqual([]);
    expect(result).not.toHaveProperty("swing");
    expect(result.signals).toEqual([]);
  });
});
