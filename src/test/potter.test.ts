import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { aggregate, analyzeTf, firedOn, signalsOn, type ScanResult, type Signal, findStructures, optionsPlan, scanTicker, type Bar, type TfBar } from "@/lib/potter/engine";
import { POTTER_ALL } from "@/lib/potter/watchlist";

// Synthetic candles: price walks one point per candle through the given waypoints.
function walk(points: number[]): TfBar[] {
  const closes: number[] = [points[0]!];
  for (let k = 1; k < points.length; k++) {
    const to = points[k]!;
    let p = closes[closes.length - 1]!;
    while (p !== to) { p += Math.sign(to - p); closes.push(p); }
  }
  return closes.map((c, i) => {
    const o = i ? closes[i - 1]! : c - 1;
    return { t: i * 3600, end: (i + 1) * 3600, o, c, h: Math.max(o, c) + 0.1, l: Math.min(o, c) - 0.1 };
  });
}
const BOX = [80, 110, 100, 110, 100, 110, 100];
const read = (points: number[]) => { const bars = walk(points); return analyzeTf("TEST", "1H", bars, bars[bars.length - 1]!.c); };

describe("PotterBox scanner", () => {
  it("detects a valid box with cost basis at the exact midpoint", () => {
    const box = findStructures(walk(BOX)).find((s) => s.kind === "BOX");
    expect(box).toBeDefined();
    expect(box!.top).toBeCloseTo(110, 0);
    expect(box!.floor).toBeCloseTo(100, 0);
    expect(box!.cb).toBeCloseTo((box!.top + box!.floor) / 2, 6);
    expect(box!.topTouches).toBeGreaterThanOrEqual(3);
    expect(box!.floorTouches).toBeGreaterThanOrEqual(3);
    expect(box!.contacts.filter((c) => c.kind === "H")).toHaveLength(box!.topTouches);
    expect(box!.contacts.filter((c) => c.kind === "L")).toHaveLength(box!.floorTouches);
  });

  it("does not call two bounces a side a box: three on the top and three on the floor are needed", () => {
    const r = read([80, 110, 100, 110, 100, 105]);
    expect(r.structures.some((s) => s.kind === "BOX")).toBe(false);
    expect(r.signal).toBeNull();
    for (const s of read([...BOX, 105]).structures.filter((x) => x.kind === "BOX")) {
      expect(s.topTouches).toBeGreaterThanOrEqual(3);
      expect(s.floorTouches).toBeGreaterThanOrEqual(3);
    }
  });

  it("rejects a one-wave range: no box and no signal", () => {
    const r = read([80, 110, 100, 110, 104]);
    expect(r.structures.some((s) => s.kind === "BOX")).toBe(false);
    expect(r.state).toBe("RANGE");
    expect(r.signal).toBeNull();
  });

  it("triggers a punchback after a breakout, a return inside and a close back above cost basis", () => {
    const before = read([...BOX, 114, 102, 105]);
    expect(before.signal?.status).not.toBe("TRIGGERED");
    const r = read([...BOX, 114, 102, 106]);
    expect(r.signal?.setup).toBe("Punchback");
    expect(r.signal?.status).toBe("TRIGGERED");
    expect(r.signal?.dir).toBe("Long");
  });

  it("never triggers inside a box away from its lines", () => {
    for (const price of [101, 102, 103, 104]) {
      expect(read([...BOX, price]).signal?.status).not.toBe("TRIGGERED");
    }
  });

  it("blocks a short into cost basis until a candle closes below it", () => {
    for (const price of [108, 107, 106]) {
      const s = read([...BOX, 110, price]).signal;
      expect(s?.status === "TRIGGERED" && s.dir === "Short").toBe(false);
    }
    const s = read([...BOX, 110, 104]).signal;
    expect(s?.setup).toBe("Cost Basis Break");
    expect(s?.status).toBe("TRIGGERED");
    expect(s?.dir).toBe("Short");
  });

  it("triggers a breakout only on a close outside the box", () => {
    expect(read([...BOX, 110]).signal?.status).toBe("READY");
    const s = read([...BOX, 111]).signal;
    expect(s?.setup).toBe("Breakout");
    expect(s?.status).toBe("TRIGGERED");
    expect(s?.stop).toBeCloseTo(110, 0);
  });

  it("builds the 24H candle from every bar of the day, anchored to midnight Eastern", () => {
    // 2026-01-06: 04:00 ET premarket, 12:00 ET, 19:00 ET after-hours, then 04:00 ET next day.
    const et = (day: number, hour: number) => Date.UTC(2026, 0, day, hour + 5) / 1000;
    const src: Bar[] = [
      { t: et(6, 4), o: 10, h: 12, l: 9, c: 11 }, { t: et(6, 12), o: 11, h: 15, l: 10, c: 14 },
      { t: et(6, 19), o: 14, h: 14.5, l: 8, c: 13 }, { t: et(7, 4), o: 13, h: 13.5, l: 12, c: 12.5 },
    ];
    const days = aggregate(src, "24H");
    expect(days).toHaveLength(2);
    expect(days[0]).toMatchObject({ o: 10, h: 15, l: 8, c: 13 });
  });

  it("builds two 12H candles a day, split at noon Eastern", () => {
    const et = (day: number, hour: number) => Date.UTC(2026, 0, day, hour + 5) / 1000;
    const src: Bar[] = [
      { t: et(6, 4), o: 10, h: 12, l: 9, c: 11 }, { t: et(6, 11), o: 11, h: 15, l: 10, c: 14 },
      { t: et(6, 12), o: 14, h: 14.5, l: 8, c: 13 }, { t: et(6, 19), o: 13, h: 13.5, l: 12, c: 12.5 },
    ];
    const halves = aggregate(src, "12H");
    expect(halves).toHaveLength(2);
    expect(halves[0]).toMatchObject({ o: 10, h: 15, l: 9, c: 14 });
    expect(halves[1]).toMatchObject({ o: 14, h: 14.5, l: 8, c: 12.5 });
  });

  it("scans only the timeframes it is asked for", () => {
    const hourly: Bar[] = walk(BOX).map(({ t, o, h, l, c }) => ({ t, o, h, l, c }));
    const res = scanTicker("TEST", hourly, [], hourly[hourly.length - 1]!.t + 86400 * 30, "Range", undefined, ["12H", "4H", "2H"]);
    expect(res.byTf.map((x) => x.tf)).toEqual(["12H", "4H", "2H"]);
  });

  it("lists fired signals for the picked timeframes only, best setup first", () => {
    const sig = (ticker: string, tf: Signal["tf"], status: Signal["status"], more: Partial<Signal> = {}) => ({ ticker, tf, status, quality: "CLEAN", rr1: 2, sameBoxOn: [], flags: [], trigger: 11, stop: 10, box: { atr: 1 }, ...more }) as unknown as Signal;
    const res = (signals: Signal[]) => ({ signals, byTf: [] }) as unknown as ScanResult;
    const list = firedOn([
      res([sig("AAA", "2H", "TRIGGERED"), sig("AAA", "W", "TRIGGERED"), sig("AAA", "4H", "READY")]),
      res([sig("BBB", "24H", "WATCH")]),
      res([sig("CCC", "24H", "TRIGGERED", { rr1: 4 }), sig("CCC", "1H", "TRIGGERED", { flags: ["Top touched 5x — exhausted"] })]),
      res([sig("DDD", "4H", "TRIGGERED", { rr1: 4, trigger: 10.1 })]),
    ], ["1H", "2H", "4H", "8H", "12H", "24H"]);
    // CCC 24H: clean, R/R 4. AAA 2H: clean, R/R 2. CCC 1H: the same but exhausted. Weekly is a long timeframe, left out.
    // DDD 4H barely closed through its line (0.1 ATR), so it ranks below the clear closes whatever its reward:risk.
    expect(list.map((s) => `${s.ticker} ${s.tf}`)).toEqual(["CCC 24H", "AAA 2H", "CCC 1H", "DDD 4H"]);
  });

  it("builds 3 Day candles from three trading days, closing 20:00 ET on the third", () => {
    // Mon Jun 1 to Fri Jun 12 2026, one bar a day at 10:00 ET (14:00 UTC).
    const days = [1, 2, 3, 4, 5, 8, 9, 10, 11, 12].map((d, i) => ({ t: Date.UTC(2026, 5, d, 14) / 1000, o: i, h: i + 1, l: i - 1, c: i + 0.5 }));
    const out = aggregate(days, "3D");
    const sizes = out.map((c) => days.filter((d) => d.t >= c.t && d.t < c.end).length);
    expect(sizes.slice(1, -1).every((n) => n === 3)).toBe(true);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(10);
    for (const c of out) expect(new Date(c.end * 1000).toISOString().slice(11, 16)).toBe("00:00"); // 20:00 EDT
  });

  it("keeps the filters distinct: fired, ready and watch never overlap and add up to All; Fired-all covers every timeframe", () => {
    const sig = (ticker: string, tf: Signal["tf"], status: Signal["status"]) => ({ ticker, tf, status, quality: "CLEAN", rr1: 2, sameBoxOn: [], flags: [], trigger: 11, stop: 10, box: { atr: 1 } }) as unknown as Signal;
    const res = (signals: Signal[]) => ({ signals, byTf: [] }) as unknown as ScanResult;
    const results = [
      res([sig("AAA", "24H", "TRIGGERED"), sig("AAA", "W", "TRIGGERED"), sig("AAA", "4H", "READY")]),
      res([sig("BBB", "24H", "READY")]), res([sig("CCC", "24H", "WATCH")]), res([sig("DDD", "24H", "WATCH"), sig("DDD", "2H", "TRIGGERED")]),
    ];
    const names = (list: Signal[]) => list.map((s) => `${s.ticker} ${s.tf}`).sort();
    const fired = names(signalsOn(results, "24H", "TRIGGERED")), ready = names(signalsOn(results, "24H", "READY")), watch = names(signalsOn(results, "24H", "WATCH"));
    expect(fired).toEqual(["AAA 24H"]);
    expect(ready).toEqual(["BBB 24H"]);
    expect(watch).toEqual(["CCC 24H", "DDD 24H"]);
    expect(names(signalsOn(results, "24H"))).toEqual([...fired, ...ready, ...watch].sort());
    const everywhere = names(firedOn(results, ["W", "24H", "12H", "4H", "2H"]));
    expect(everywhere).toEqual(["AAA 24H", "AAA W", "DDD 2H"]);
  });

  it("uses the Focused dashboard's All list as the watchlist", () => {
    const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
    const list = JSON.parse(/const LIST_SYMBOLS = (\[[^\]]*\]);/.exec(html)![1]!) as string[];
    expect([...POTTER_ALL]).toEqual(list.slice(list.indexOf("AAPL")));
  });

  it("sets the strike at the target and the expiry at one week per structure plus a buffer week", () => {
    const s = read([...BOX, 111]).signal!;
    const plan = optionsPlan({ ...s, structuresInPath: 4 }, "Range", Date.UTC(2026, 0, 5) / 1000);
    expect(plan.strike).toContain("call (at Target 1)");
    expect(plan.expiry).toContain("4 structures + 1 buffer = 5 weeks");
    expect(optionsPlan({ ...s, structuresInPath: 1 }, "Downtrend", Date.UTC(2026, 0, 5) / 1000).expiry).toContain("raised to 4 weeks");
  });
});
