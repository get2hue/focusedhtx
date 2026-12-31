import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { canReplaceNested, aggregate, analyzeTf, cleanBars, applyHourlyEntries, dropThinPrints, withHalfHours, firedOn, rankSignals, signalsOn, pickSetupAnalysis, type ScanResult, type Signal, type Structure, type Tf, type TfAnalysis, findStructures, findImpulse, optionsPlan, scanTicker, type Bar, type TfBar } from "@/lib/potter/engine";
import { POTTER_CONFIG } from "@/lib/potter/config";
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
// The entries the Dec 16 playbook switched off (cost basis crosses, wick entries, breaks away from the empty space) stay in the engine behind these switches.
// Freeze the pre-Dec-20 search settings for fixtures testing the older entry and option rules.
const LEGACY = { ...POTTER_CONFIG, fineConfirmTfs: [] as readonly string[], swingScales: [0.6, 0.4, 0.9], contactAtr: 0.6, minRoomAtr: 1, wallEntriesOnly: false, intoSpaceOnly: false, earlyEntries: true };
const readOld = (points: number[]) => { const bars = walk(points); return analyzeTf("TEST", "1H", bars, bars[bars.length - 1]!.c, LEGACY); };

describe("PotterBox scanner", () => {
  it("finds a tight consolidation after a big impulse without dropping the bounce or space rules", () => {
    const closes = [150, 140, 130, 120, 110, 100, 102, 100, 102, 100, 102, 100];
    const bars: TfBar[] = closes.map((c, i) => {
      const o = closes[i - 1] ?? 160;
      return { t: i * 3600, end: (i + 1) * 3600, o, c, h: Math.max(o, c) + 0.05, l: Math.min(o, c) - 0.05 };
    });
    expect(findStructures(bars, LEGACY).some((x) => x.kind === "BOX")).toBe(false);
    const box = findStructures(bars).find((x) => x.kind === "BOX");
    expect(box).toBeDefined();
    expect(box!.topTouches).toBeGreaterThanOrEqual(2);
    expect(box!.floorTouches).toBeGreaterThanOrEqual(2);
    expect(box!.impulse?.dir).toBe(-1);
    expect(box!.impulse!.atrs).toBeGreaterThanOrEqual(POTTER_CONFIG.setupImpulseAtr);
    expect(box!.impulse!.filled).toBeLessThanOrEqual(POTTER_CONFIG.spaceFilledPct);
  });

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

  it("calls two bounces a side a box (playbook: two-to-three per side passes), never fewer", () => {
    const r = read([80, 110, 100, 110, 100, 105]);
    const early = r.structures.find((s) => s.kind === "BOX");
    expect(Math.min(early!.topTouches, early!.floorTouches)).toBe(2);
    for (const s of read([...BOX, 105]).structures.filter((x) => x.kind === "BOX")) {
      expect(s.topTouches).toBeGreaterThanOrEqual(2);
      expect(s.floorTouches).toBeGreaterThanOrEqual(2);
    }
  });

  it("rejects a one-wave range: no box and no signal", () => {
    const r = read([80, 110, 100, 110, 104]);
    expect(r.structures.some((s) => s.kind === "BOX")).toBe(false);
    expect(r.state).toBe("RANGE");
    expect(r.signal).toBeNull();
  });

  it("triggers a punchback after a breakout, a return inside and a close back above cost basis", () => {
    const before = readOld([...BOX, 114, 102, 105]);
    expect(before.signal?.status).not.toBe("TRIGGERED");
    const r = readOld([...BOX, 114, 102, 106]);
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
      const s = readOld([...BOX, 110, price]).signal;
      expect(s?.status === "TRIGGERED" && s.dir === "Short").toBe(false);
    }
    const s = readOld([...BOX, 110, 104]).signal;
    expect(s?.setup).toBe("Cost Basis Break");
    expect(s?.status).toBe("TRIGGERED");
    expect(s?.dir).toBe("Short");
  });

  it("triggers a breakout only on a close outside the box", () => {
    // At the top without a close through it: Watch, to be armed.
    expect(readOld([...BOX, 110]).signal?.status).toBe("WATCH");
    const s = readOld([...BOX, 111]).signal;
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
    const sig = (ticker: string, tf: Signal["tf"], status: Signal["status"], more: Partial<Signal> = {}) => ({ ticker, tf, status, quality: "CLEAN", rr1: 2, sameBoxOn: [], flags: [], bars: [], trigger: 11, stop: 10, box: { atr: 1 }, ...more }) as unknown as Signal;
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
    const sig = (ticker: string, tf: Signal["tf"], status: Signal["status"]) => ({ ticker, tf, status, quality: "CLEAN", rr1: 2, sameBoxOn: [], flags: [], bars: [], trigger: 11, stop: 10, box: { atr: 1 } }) as unknown as Signal;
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
    const s = readOld([...BOX, 111]).signal!;
    const plan = optionsPlan({ ...s, structuresInPath: 4 }, "Range", Date.UTC(2026, 0, 5) / 1000);
    expect(plan.strike).toContain("call (at Target 1)");
    expect(plan.expiry).toContain("4 structures + 1 buffer = 5 weeks");
    expect(optionsPlan({ ...s, structuresInPath: 1 }, "Downtrend", Date.UTC(2026, 0, 5) / 1000).expiry).toContain("raised to 4 weeks");
  });

  // Bounce finding (Dec 2026): real boxes were missed, so far fewer setups showed than Potter's rules give.
  const WOBBLE = [80, 110, 100, 110, 100, 106, 100, 110, 103];
  it("sits through a turn in mid-box and still counts three bounces a side", () => {
    const box = findStructures(walk(WOBBLE)).find((x) => x.kind === "BOX");
    expect(box?.topTouches).toBe(3);
    expect(box?.floorTouches).toBe(3);
    expect(findStructures(walk(WOBBLE), { ...POTTER_CONFIG, maxMisses: 0 }).some((x) => x.kind === "BOX" && x.topTouches >= 3 && x.floorTouches >= 3)).toBe(false);
  });
  it("counts a wick that reaches the line as a bounce", () => {
    const bars = walk(WOBBLE).map((b) => (b.c === 106 && b.o === 105 ? { ...b, h: 110 } : b));
    expect(findStructures(bars).find((x) => x.kind === "BOX")?.topTouches).toBe(4);
    expect(findStructures(bars, { ...POTTER_CONFIG, wickContacts: false }).find((x) => x.kind === "BOX")?.topTouches).toBe(3);
  });
  // Line placement (Dec 2026): the user's CDW 2H box sat on the real bounce prices; ours was averaged into the candles.
  it("draws each line on the bounces that reached it, not dragged in by a turn in mid-box", () => {
    const box = findStructures(walk(WOBBLE)).find((x) => x.kind === "BOX")!;
    expect(box.top).toBeCloseTo(110, 5);
    expect(box.floor).toBeCloseTo(100, 5);
    expect(box.contacts.every((c) => c.price === 110 || c.price === 100)).toBe(true);
  });
  it("leaves out single prints with no range before and after the session, keeps them inside it", () => {
    // 2026-12-09 ET (UTC-5): a 16:30 print at 181.00 that never traded, and a real flat bar at 10:00.
    const at = (h: number, m: number) => Date.UTC(2026, 11, 9, h + 5, m) / 1000;
    const flat = (t: number, p: number) => ({ t, o: p, h: p, l: p, c: p });
    const kept = dropThinPrints([{ t: at(9, 30), o: 183, h: 184, l: 182, c: 183.5 }, flat(at(10, 0), 183.5), { t: at(15, 30), o: 183.5, h: 184, l: 183, c: 183.67 }, flat(at(16, 30), 181), { t: at(17, 0), o: 183.6, h: 183.9, l: 183.5, c: 183.7 }]);
    expect(kept.map((b) => b.c)).toEqual([183.5, 183.5, 183.67, 183.7]);
  });
  // Lines and entry confirmation (Dec 2026, the user's NU 24H and CVNA examples).
  it("draws the line on the outer wall of its bounces, not their average", () => {
    const box = findStructures(walk([80, 110, 100, 111, 99, 110, 100, 105])).find((x) => x.kind === "BOX")!;
    expect(box.top).toBe(111);
    expect(box.floor).toBe(99);
    expect(box.cb).toBe(105);
  });
  it("fires a higher-timeframe box when an hourly candle closes outside it and holds, not before", () => {
    // Hourly candles round the clock make a 2H box 100-110; then one more hour.
    const closes = walk([...BOX, 105]).map((b) => b.c);
    const hours: Bar[] = closes.map((c, i) => ({ t: Date.UTC(2026, 11, 7, 5) / 1000 + i * 3600, o: i ? closes[i - 1]! : c, h: Math.max(c, closes[i - 1] ?? c) + 0.1, l: Math.min(c, closes[i - 1] ?? c) - 0.1, c }));
    const last = hours[hours.length - 1]!;
    const next = (c: number): Bar => ({ t: last.t + 3600, o: last.c, h: Math.max(c, last.c), l: Math.min(c, last.c), c });
    const scan = (extra: Bar[]) => { const all = [...hours, ...extra]; return scanTicker("TEST", all, [], all[all.length - 1]!.t + 3600, "Range", LEGACY, ["2H", "1H"]); };
    const four = (r: ScanResult) => r.byTf.find((x) => x.tf === "2H")!;
    const base = four(scan([]));
    expect(base.state).toBe("BOX");
    expect(base.box!.phase).toBe("in");
    const { top } = base.box!;
    const inside = four(scan([next(top - 1)])).signal;
    expect(inside?.status === "TRIGGERED" && inside.setup === "Breakout").toBe(false);
    const out = four(scan([next(top + 2)])).signal!;
    expect(out.setup).toBe("Breakout");
    expect(out.status).toBe("TRIGGERED");
    expect(out.triggerTf).toBe("1H");
    expect(out.stop).toBe(top); // the stop is the wall itself: a close back inside the box
    expect(out.stopText).toContain("never a percentage");
    expect(out.flip.dir).toBe("Short"); // the standing plan the other way, from the floor
    expect(out.stopText).toContain("1H candle closes");
    // Closed out, then closed back inside: no box-break entry, including Cleaner Entry. Cost basis rules still apply.
    const failed = four(scan([next(top + 2), { ...next(top - 1), t: last.t + 7200 }])).signal;
    expect(failed?.status === "TRIGGERED" && (failed.setup === "Breakout" || failed.setup === "Breakdown" || failed.setup === "Cleaner Entry")).toBe(false);
  });
  const OFFERED: Tf[] = ["M", "W", "3D", "24H", "12H", "8H", "4H", "2H", "1H"];
  const fakeAnalysis = (tf: Tf): TfAnalysis => {
    const box: Structure = {
      kind: "BOX", top: 110, floor: 100, cb: 105, height: 10, topTouches: 3, floorTouches: 3,
      contacts: [...[0, 2, 4].map((i) => ({ i, kind: "H" as const, price: 110 })), ...[1, 3, 5].map((i) => ({ i, kind: "L" as const, price: 100 }))],
      quality: "CLEAN", startI: 0, lastContactI: 5, lastContact: "L", atr: 1,
      phase: "in", brokeDir: 0, breakI: -1, reenterI: -1, isVoid: false, retested: false, extremeAfterBreak: NaN, endI: 5, impulse: { fromI: 0, toI: 0, dir: -1, from: 130, to: 110, atrs: 20, filled: 0 },
    };
    const bars: TfBar[] = [{ t: 0, end: 100, o: 104, h: 109, l: 101, c: 105 }];
    return { tf, state: "BOX", box, structures: [box], signal: null, bars, live: 105 };
  };
  const hourlyClose = (c: number, t = 100): TfBar => ({ t, end: t + 100, o: 105, h: Math.max(105, c), l: Math.min(105, c), c });

  it("uses a closed 1H entry on every offered timeframe, Monthly through 1H", () => {
    const analyses = OFFERED.filter((tf) => tf !== "1H").map(fakeAnalysis);
    applyHourlyEntries("TEST", analyses, [hourlyClose(112)], 112);
    expect(analyses.map((a) => a.signal?.tf)).toEqual(OFFERED.filter((tf) => tf !== "1H"));
    for (const a of analyses) {
      expect(a.signal?.status).toBe("TRIGGERED");
      expect(a.signal?.triggerTf).toBe("1H");
      expect(a.signal?.trigger).toBe(112);
      expect(a.signal?.live).toBe(112);
    }
  });
  it("fires 15m, 30m, 45m and 1H boxes on the 15-minute close; 2H and longer keep the 1H close", () => {
    // The hourly candle is still inside the box; the newest 15-minute candle closed above the top.
    const fine = { tf: "15m" as const, bars: [hourlyClose(106, 100), hourlyClose(112, 200)] };
    for (const tf of ["15m", "30m", "45m", "1H"] as Tf[]) {
      const a = fakeAnalysis(tf);
      applyHourlyEntries("TEST", [a], [hourlyClose(106)], 112, POTTER_CONFIG, fine);
      expect(a.signal?.status, tf).toBe("TRIGGERED");
      expect(a.signal?.triggerTf, tf).toBe("15m");
      expect(a.signal?.trigger, tf).toBe(112);
      expect(a.signal?.firedAt, tf).toBe(300);
    }
    for (const tf of ["2H", "4H", "24H", "W"] as Tf[]) {
      const a = fakeAnalysis(tf);
      applyHourlyEntries("TEST", [a], [hourlyClose(106)], 112, POTTER_CONFIG, fine);
      expect(a.signal?.status, tf).not.toBe("TRIGGERED");
      expect(a.signal?.triggerTf ?? "1H", tf).toBe("1H");
    }
    // Without smaller candles a short box must not fire on a substituted 1H close.
    const none = fakeAnalysis("30m");
    applyHourlyEntries("TEST", [none], [hourlyClose(112)], 112);
    expect(none.signal).toBeNull();
  });
  it("removes a higher-timeframe break when the newest 1H close is back inside", () => {
    const a = fakeAnalysis("24H");
    a.box!.phase = "out"; a.box!.breakI = 0; a.box!.brokeDir = 1;
    a.signal = { setup: "Breakout", status: "TRIGGERED" } as Signal;
    applyHourlyEntries("TEST", [a], [hourlyClose(112), hourlyClose(105, 200)], 105);
    expect(a.signal).toBeNull();
  });
  it.each(["15m", "30m", "45m", "1H"] as Tf[])("never substitutes a 30-minute confirming close on %s", (tf) => {
    const a = fakeAnalysis(tf);
    applyHourlyEntries("TEST", [a], [hourlyClose(112)], 112, POTTER_CONFIG, { tf: "30m", bars: [hourlyClose(112)] });
    expect(a.signal).toBeNull();
  });
  it.each(["15m", "30m", "45m", "1H"] as Tf[])("recovers a valid 15-minute entry on an out %s box even when the native draft has no targets", (tf) => {
    const a = fakeAnalysis(tf);
    a.box!.phase = "out"; a.box!.brokeDir = 1; a.box!.breakI = 0;
    a.bars = [hourlyClose(135)];
    const native = analyzeTf("TEST", tf, a.bars, 112, POTTER_CONFIG, { box: a.box!, structures: a.structures });
    expect(native.signal).toBeNull();
    applyHourlyEntries("TEST", [native], [hourlyClose(105)], 112, POTTER_CONFIG, { tf: "15m", bars: [hourlyClose(105), hourlyClose(112, 200)] });
    expect(native.signal?.setup).toBe("Breakout");
    expect(native.signal?.trigger).toBe(112);
    expect(native.signal?.targets.map((t) => t.price)).toEqual([121, 130]);
    expect(native.signal?.triggerTf).toBe("15m");
  });
  it("rejects a confirming entry when there is no target ahead", () => {
    const a = fakeAnalysis("4H");
    applyHourlyEntries("TEST", [a], [hourlyClose(105), hourlyClose(135)], 135);
    expect(a.signal).toBeNull();
  });
  it("does not revive an expired native break merely because its provisional signal was rejected", () => {
    const a = fakeAnalysis("4H");
    a.box!.phase = "out"; a.box!.brokeDir = 1; a.box!.breakI = 0;
    a.bars = Array.from({ length: 6 }, (_, i) => hourlyClose(135, i * 100));
    applyHourlyEntries("TEST", [a], [hourlyClose(105), hourlyClose(112)], 112);
    expect(a.signal).toBeNull();
  });
  it("chooses the cleaner equal-state box without hiding an earlier valid Fired candidate", () => {
    const dirty = fakeAnalysis("4H"), clean = fakeAnalysis("4H"), waiting = fakeAnalysis("4H");
    dirty.box!.quality = "DIRTY";
    for (const a of [dirty, clean]) applyHourlyEntries("TEST", [a], [hourlyClose(105), hourlyClose(112)], 112);
    applyHourlyEntries("TEST", [waiting], [hourlyClose(105), hourlyClose(109.8)], 109.8);
    expect(pickSetupAnalysis(dirty, [clean])).toBe(clean);
    expect(pickSetupAnalysis(clean, [dirty])).toBe(clean);
    expect(pickSetupAnalysis(dirty, [waiting])).toBe(dirty);
  });
  const hours = (...closes: number[]) => closes.map((c, i) => hourlyClose(c, 100 + i * 100));
  it("fires a cost basis entry only on the 1H close through cost basis, not on the higher timeframe's own close", () => {
    // The 4H candle crossed cost basis, but no hourly candle just did: waiting, not Fired.
    const stale = fakeAnalysis("4H");
    stale.signal = { setup: "Cost Basis Break", status: "TRIGGERED" } as Signal;
    applyHourlyEntries("TEST", [stale], hours(107, 107, 107), 107, LEGACY);
    expect(stale.signal?.status).not.toBe("TRIGGERED");
    // A 1H candle closes up through cost basis 105: Fired on every timeframe's box.
    for (const tf of OFFERED) {
      const a = fakeAnalysis(tf);
      applyHourlyEntries("TEST", [a], hours(103, 107), 107, LEGACY);
      expect(a.signal?.setup).toBe("Cost Basis Break");
      expect(a.signal?.status).toBe("TRIGGERED");
      expect(a.signal?.dir).toBe("Long");
      expect(a.signal?.triggerTf).toBe("1H");
      expect(a.signal?.trigger).toBe(107);
      expect(a.signal?.firedAt).toBe(300);
    }
    // ...and down through it is the short.
    const down = fakeAnalysis("24H");
    applyHourlyEntries("TEST", [down], hours(107, 107, 103), 103, LEGACY);
    expect(down.signal?.status).toBe("TRIGGERED");
    expect(down.signal?.dir).toBe("Short");
    // One hourly close later it is no longer an entry.
    const late = fakeAnalysis("24H");
    applyHourlyEntries("TEST", [late], hours(107, 103, 103), 103, LEGACY);
    expect(late.signal?.status).not.toBe("TRIGGERED");
  });
  it("keeps a wall break on a 24H or Weekly box Fired past the first hour only while price is still at the entry", () => {
    const run = (tf: Tf, live: number, ...closes: number[]) => { const a = fakeAnalysis(tf); applyHourlyEntries("TEST", [a], hours(...closes), live); return a.signal; };
    // Broke out at 112 three hourly closes ago and price is still there: the entry is still listed, with its own confirming time.
    const kept = run("24H", 112.5, 105, 112, 112.4, 112.5);
    expect(kept?.status).toBe("TRIGGERED");
    expect(kept?.held).toBe(true);
    expect(kept?.firedAt).toBe(300);
    expect(run("W", 112.5, 105, 112, 112.4, 112.5)?.status).toBe("TRIGGERED");
    // The first hour is not a held entry.
    expect(run("24H", 112, 105, 112)?.held).toBeUndefined();
    // Most of the way to Target 1 already: no longer an entry.
    const t1 = kept!.targets[0]!.price;
    expect(run("24H", t1, 105, 112, 112.4, t1)?.status).not.toBe("TRIGGERED");
    // Past the 24H hold (one session of hourly candles) it is gone; shorter boxes never hold.
    expect(run("24H", 112.5, 105, 112, ...Array.from({ length: POTTER_CONFIG.firedHold["24H"]! }, () => 112.5))?.status).not.toBe("TRIGGERED");
    expect(run("4H", 112.5, 105, 112, 112.4, 112.5)).toBeNull();
  });
  it("stops showing Fired once the 1H close that broke the box is no longer one of the newest hourly candles", () => {
    const run = (...closes: number[]) => { const a = fakeAnalysis("4H"); applyHourlyEntries("TEST", [a], hours(...closes), closes[closes.length - 1]!); return a.signal; };
    expect(POTTER_CONFIG.hourlyFreshBars).toBe(1);
    const first = run(105, 112);
    expect(first?.status).toBe("TRIGGERED");
    expect(first?.firedAt).toBe(300);
    // The next hourly candle closes, still above the box: the entry has passed, nothing is Fired or Ready.
    expect(run(105, 112, 113)).toBeNull();
    expect(run(105, 112, 113, 114, 115)).toBeNull();
    // The same with the 4H candle itself closed outside (the user's BKNG card).
    const a = fakeAnalysis("4H");
    a.box!.phase = "out"; a.box!.breakI = 0; a.box!.brokeDir = 1;
    a.signal = { setup: "Breakout", status: "TRIGGERED" } as Signal;
    applyHourlyEntries("TEST", [a], hours(105, 112, 113, 114, 115), 115);
    expect(a.signal).toBeNull();
  });
  it("shows Watch at the top or floor of the box, Ready once price is through the line, nothing in mid-box", () => {
    const at = (live: number, lastClose = live) => { const a = fakeAnalysis("4H"); applyHourlyEntries("TEST", [a], hours(lastClose > 105 ? 107 : 103, lastClose), live, LEGACY); return a.signal; };
    const top = at(109.8);
    expect([top?.status, top?.setup, top?.dir, top?.trigger]).toEqual(["WATCH", "Breakout", "Long", 110]);
    const floor = at(100.2);
    expect([floor?.status, floor?.setup, floor?.dir, floor?.trigger]).toEqual(["WATCH", "Breakdown", "Short", 100]);
    // Price is above the top while the hourly candle is still open (last close inside): Ready.
    expect(at(110.5, 109.8)?.status).toBe("READY");
    expect(at(99.5, 100.2)?.status).toBe("READY");
    // Mid-box, away from every line: no card.
    expect(at(107.5)).toBeNull();
    expect(at(102.5)).toBeNull();
  });
  it("puts Ready setups nearest their entry first, even on a lower timeframe", () => {
    const sig = (ticker: string, tf: Tf, live: number, rr1: number) => ({ ticker, tf, live, status: "READY", trigger: 100, stop: 99, quality: "CLEAN", rr1, sameBoxOn: [], flags: [], bars: [], box: { atr: 1 } }) as unknown as Signal;
    const ranked = rankSignals([sig("FAR", "W", 105, 5), sig("NEXT", "1H", 101, 1), sig("MID", "4H", 102, 3)]);
    expect(ranked.map((s) => s.ticker)).toEqual(["NEXT", "MID", "FAR"]);
  });
  it("calls bounces a box only after an impulse move left empty space in front of them", () => {
    // One calm candle a point at a time, then a 20-point drop in two candles, then six bounces between 100 and 110.
    const closes = [130, 129, 130, 129, 130, 129, 130, 129, 130, 129, 130, 129, 130, 129, 130, 129, 130, 120, 110, ...walk([110, 100, 110, 100, 110, 100, 110, 105]).map((b) => b.c).slice(1)];
    const bars: TfBar[] = closes.map((c, i) => { const o = i ? closes[i - 1]! : c; return { t: i * 3600, end: (i + 1) * 3600, o, c, h: Math.max(o, c) + 0.1, l: Math.min(o, c) - 0.1 }; });
    const box = findStructures(bars).find((x) => x.kind === "BOX" && x.impulse)!;
    expect(box.impulse?.dir).toBe(-1);
    expect(box.impulse?.from).toBe(130);
    expect(box.impulse?.to).toBeLessThanOrEqual(110);
    // The same bounces with no move that size leading in (the bar is set out of reach) are only a range: no box, no entry.
    const calm = { ...POTTER_CONFIG, requireImpulse: true, impulseAtr: 50 };
    expect(findStructures(bars, calm).some((x) => x.kind === "BOX")).toBe(false);
    expect(analyzeTf("TEST", "1H", bars, 105, calm).signal).toBeNull();
    expect(POTTER_CONFIG.impulseAtr).toBeGreaterThan(0);
    // The sequence is impulse / empty space, consolidation, then the move: the impulse is required.
    expect(POTTER_CONFIG.requireImpulse).toBe(true);
    // A move that is mostly the box itself leaves no empty space, so it is not an impulse: 112 -> 100 into a 100-110 box.
    const atr = bars.map(() => 2);
    const inBox = bars.map((b, i) => (i === 18 ? { ...b, o: 112, c: 100, h: 112.1, l: 99.9 } : b));
    expect(findImpulse(inBox, atr, 19, { ...POTTER_CONFIG, impulseBars: 1 }, { top: 110, floor: 100 })).toBeNull();
    expect(findImpulse(bars, atr, 19, POTTER_CONFIG, { top: 110, floor: 100 })?.from).toBe(130);
  });
  it("keeps an impulse that gives back a little, and drops one that gives back a lot", () => {
    // 130 down to 110 into a 100-110 box, with one candle against the move part-way down.
    const mk = (back: number): Bar[] => {
      const closes = [130, 126, 122, 122 + back, 118, 114, 110];
      return closes.map((c, i) => { const o = i ? closes[i - 1]! : 130; return { t: i * 3600, o, c, h: Math.max(o, c), l: Math.min(o, c) }; });
    };
    const atr = mk(1).map(() => 2), box = { top: 110, floor: 100 };
    expect(POTTER_CONFIG.impulseOpposePct).toBe(0.2);
    expect(findImpulse(mk(1), atr, 6, POTTER_CONFIG, box)?.from).toBe(130);
    // Giving back 6 of a 20-point move is no longer one clear move: only the last leg (after it) is left.
    expect(findImpulse(mk(6), atr, 6, POTTER_CONFIG, box)?.from).not.toBe(130);
  });
  it("pulls back a stray after-hours print instead of showing it as the price (MA 667.79)", () => {
    const day = Date.UTC(2026, 11, 11), at = (h: number, m: number) => (day + (h + 5) * 3600_000 + m * 60_000) / 1000;
    const calm: Bar[] = Array.from({ length: 30 }, (_, i) => ({ t: at(9, 30) + (i - 40) * 1800, o: 661, h: 661.6, l: 660.4, c: 661 + (i % 2) * 0.3 }));
    const feed: Bar[] = [...calm, { t: at(15, 30), o: 660.48, h: 661.69, l: 659.16, c: 661.45 }, { t: at(16, 0), o: 661.22, h: 667.79, l: 661.22, c: 667.79 }, { t: at(16, 30), o: 662, h: 662, l: 662, c: 662 }, { t: at(16, 45), o: 662, h: 662, l: 662, c: 662 }];
    const last = cleanBars(feed).at(-1)!;
    expect(last.t).toBe(at(16, 0));
    expect(last.c).toBeLessThan(662.5);
    expect(last.h).toBeLessThan(662.5);
    // A real after-hours move that the next prices confirm is kept.
    const real = cleanBars([...feed.slice(0, -2), { t: at(16, 30), o: 667.5, h: 668, l: 667, c: 667.6 }, { t: at(17, 0), o: 667.6, h: 668.2, l: 667.2, c: 668 }]);
    expect(real.find((b) => b.t === at(16, 0))!.c).toBe(667.79);
  });
  it("targets the most recent empty space, and only while it is untouched", () => {
    // An older, bigger drop (160 -> 118), a bounce, then a newer drop (128 -> 119) into a 110-120 box.
    const closes = [160, 118, 128, 119];
    const two: Bar[] = closes.map((c, i) => { const o = i ? closes[i - 1]! : 160; return { t: i * 3600, o, c, h: Math.max(o, c), l: Math.min(o, c) }; });
    const atr2 = two.map(() => 2), wall = { top: 120, floor: 110 };
    expect(POTTER_CONFIG.recentSpace).toBe(true);
    expect(findImpulse(two, atr2, 3, POTTER_CONFIG, wall)?.from).toBe(128);
    expect(findImpulse(two, atr2, 3, { ...POTTER_CONFIG, recentSpace: false }, wall)?.from).toBe(160);
    // 130 -> 110 into a 100-110 box: nothing has traded back above 110, so the space is untouched.
    const cl = [130, 129, 130, 129, 130, 129, 130, 129, 130, 129, 130, 129, 130, 129, 130, 129, 130, 120, 110, ...walk([110, 100, 110, 100, 110, 100, 110, 105]).map((x) => x.c).slice(1)];
    const bars: TfBar[] = cl.map((c, i) => { const o = i ? cl[i - 1]! : c; return { t: i * 3600, end: (i + 1) * 3600, o, c, h: Math.max(o, c) + 0.1, l: Math.min(o, c) - 0.1 }; });
    const clean = analyzeTf("TEST", "1H", bars, 109.5, POTTER_CONFIG).signal!;
    expect(clean.box.impulse!.filled).toBeLessThan(0.05);
    expect(clean.dir).toBe("Long");
    expect(clean.flags).toContain("Empty space above to fill");
    expect(clean.targets.at(-1)!.price).toBe(130);
    // The imbalance (Target 1) is the literal midpoint from the entry to the end of the space; the stop is the wall.
    expect(clean.targets[0]!.price).toBe((clean.trigger + 130) / 2);
    expect(clean.targets[0]!.label).toContain("trim 60% (playbook range 50-70%)");
    expect(clean.stop).toBe(110);
    expect([clean.spaceSide, clean.spaceEnd]).toEqual(["above", 130]);
    // A wick back up to 125 has already used most of that space: it is no longer the target.
    const last = bars.length - 8;
    const used = bars.map((x, i) => (i === last ? { ...x, h: 125 } : x));
    // With the space spent the box no longer qualifies at all (the Dec 14 spec); the older, looser reading only flags it.
    expect(POTTER_CONFIG.requireUntouchedSpace).toBe(true);
    expect(analyzeTf("TEST", "1H", used, 109.5, POTTER_CONFIG).signal).toBeNull();
    const spent = analyzeTf("TEST", "1H", used, 109.5, { ...POTTER_CONFIG, requireUntouchedSpace: false, intoSpaceOnly: false }).signal!;
    expect(spent.box.impulse!.filled).toBeGreaterThan(POTTER_CONFIG.spaceFilledPct);
    expect(spent.flags).not.toContain("Empty space above to fill");
    expect(spent.flags.join(" / ")).toContain("Space above already traded into");
    expect(spent.targets.some((t) => t.price === 130)).toBe(false);
  });
  it("reads the newest live box within reach of price and tries every wave as a box start", () => {
    expect(POTTER_CONFIG.preferBox).toBe("any");
    expect(POTTER_CONFIG.everyStart).toBe(true);
  });
  it("targets the far side of the empty space: half at the midpoint, the rest where the one-way move began", () => {
    // A clear move up from 80 into a 100-110 box: the empty space is below, so the trade is the break down.
    const down = read([...BOX, 98]).signal!;
    expect(down.dir).toBe("Short");
    expect(down.flags).toContain("Empty space below to fill");
    const end = down.targets[down.targets.length - 1]!;
    expect(end.label).toContain("where the one-way move began");
    expect(end.price).toBeLessThanOrEqual(81);
    expect(down.targets[0]!.price).toBeCloseTo((down.trigger + end.price) / 2, 5);
    // The break the other way is not the gap fade.
    expect(readOld([...BOX, 110, 112]).signal!.flags).toContain("Away from the empty space");
    // ...and since Dec 16 it is not listed at all.
    expect(read([...BOX, 110, 112]).signal).toBeNull();
  });
  it("lists only a break of the wall that faces the untouched empty space, after a big move (Dec 16 playbook)", () => {
    expect([POTTER_CONFIG.wallEntriesOnly, POTTER_CONFIG.intoSpaceOnly, POTTER_CONFIG.earlyEntries, POTTER_CONFIG.setupImpulseAtr]).toEqual([true, true, false, 2]);
    // The test box: a big move down from 130 into 100-110, so the empty space is above and the top is the call level.
    const run = (closes: number[], live = closes[closes.length - 1]!, change?: (a: TfAnalysis) => void) => { const a = fakeAnalysis("4H"); change?.(a); applyHourlyEntries("TEST", [a], hours(...closes), live); return a.signal; };
    // At the call level: Watch. A 1H close above it: Fired, stop at the wall, the put level kept as the plan the other way.
    expect([run([107, 109.8])?.status, run([107, 109.8])?.setup]).toEqual(["WATCH", "Breakout"]);
    const fired = run([105, 112])!;
    expect([fired.status, fired.setup, fired.dir, fired.stop, fired.flip.trigger]).toEqual(["TRIGGERED", "Breakout", "Long", 110, 100]);
    expect(fired.flags).toContain("Empty space above to fill");
    // The put level faces no empty space: at it, or through it, nothing is listed.
    expect(run([103, 100.2])).toBeNull();
    expect(run([105, 98])).toBeNull();
    // Inside the box nothing fires: not a close through cost basis, not a wick under the floor that closes back in.
    expect(run([103, 107])).toBeNull();
    const wick = fakeAnalysis("4H");
    applyHourlyEntries("TEST", [wick], [hourlyClose(103, 100), { t: 200, end: 300, o: 103, h: 103, l: 98, c: 102 }], 102);
    expect(wick.signal).toBeNull();
    // A small move in front of the box is not the playbook's big move.
    expect(run([105, 112], 112, (a) => { a.box!.impulse!.atrs = 1.5; })).toBeNull();
    // Once price has traded back into the space it is no longer a setup.
    expect(run([105, 112], 112, (a) => { a.box!.impulse!.filled = 0.6; })).toBeNull();
  });
  it("passes a box at two bounces a side and ranks the three-bounce standard box first", () => {
    expect(POTTER_CONFIG.minContactsPerSide).toBe(2);
    expect(POTTER_CONFIG.standardContacts).toBe(3);
    const sig = (ticker: string, n: number) => ({ ticker, tf: "4H", live: 100, status: "TRIGGERED", trigger: 100, stop: 99.9, quality: "CLEAN", rr1: 2, sameBoxOn: [], flags: [], bars: [], topTouches: n, floorTouches: n, box: { atr: 1 } }) as unknown as Signal;
    expect(rankSignals([sig("EARLY", 2), sig("STANDARD", 3)]).map((s) => s.ticker)).toEqual(["STANDARD", "EARLY"]);
    // One wave up and one down sharing a line is a range, never a box.
    const one = walk([110, 100, 110, 104]);
    expect(findStructures(one).some((x) => x.kind === "BOX")).toBe(false);
  });
  it("reads the box price is still in, not a looser range drawn over it later", () => {
    const points = [...BOX, 110, 100, 107, 103, 107, 104];
    const bars = walk(points), live = bars[bars.length - 1]!.c;
    expect(analyzeTf("TEST", "1H", bars, live).state).toBe("BOX");
  });
  it("builds hourly candles on the hour from half-hour bars, like a charting platform", () => {
    // 2026-12-07 ET: the hourly feed cuts 09:30-10:30; the chart the user reads cuts 09:00-10:00.
    const at = (h: number, m: number) => Date.UTC(2026, 11, 7, h + 5, m) / 1000;
    const bar = (t: number, o: number, h: number, l: number, c: number): Bar => ({ t, o, h, l, c });
    const hourly = [bar(at(9, 0), 323.27, 324.34, 323.27, 324.34), bar(at(9, 30), 324.34, 327.22, 323.71, 323.91)];
    const halves = [bar(at(9, 0), 323.27, 324.34, 323.27, 324.34), bar(at(9, 30), 324.34, 327.22, 324.34, 326.39), bar(at(10, 0), 326.07, 326.07, 323.71, 323.91), bar(at(10, 30), 323.9, 323.9, 321.74, 321.74)];
    const older = bar(at(9, 0) - 86400 * 3, 320, 321, 319, 320.5);
    const out = aggregate(withHalfHours([older, ...hourly], halves), "1H");
    expect(out.map((b) => [b.o, b.c])).toEqual([[320, 320.5], [323.27, 326.39], [326.07, 321.74]]);
  });
});

describe("proven higher-timeframe boxes survive unqualified whole consolidations", () => {
  const box = { kind: "BOX", isVoid: false, impulse: { filled: 0.1, atrs: 3 } } as Structure;
  it("keeps proven boxes when the whole consolidation still lacks its bounces", () => {
    expect(canReplaceNested({ ...box, kind: "RANGE" })).toBe(false);
  });
  it("keeps proven boxes when the whole consolidation's empty space has been filled or its impulse is too small", () => {
    expect(canReplaceNested({ ...box, impulse: { ...box.impulse!, filled: 0.6 } })).toBe(false);
    expect(canReplaceNested({ ...box, impulse: { ...box.impulse!, atrs: 1.9 } })).toBe(false);
  });
  it("still replaces nested boxes when the whole box meets the unchanged playbook gates", () => {
    expect(canReplaceNested(box)).toBe(true);
    expect(canReplaceNested({ ...box, isVoid: true })).toBe(false);
  });
});

describe("retest reach", () => {
  it("measures a wall tag on the confirming candles, so a Weekly box's wide ATR cannot stretch it", async () => {
    const { retestReach } = await import("@/lib/potter/engine");
    const { POTTER_CONFIG } = await import("@/lib/potter/config");
    const hours = Array.from({ length: 60 }, (_, i) => ({ t: i * 3600, o: 100, h: 101, l: 99, c: 100 }));
    // Weekly ATR 26, hourly range 2: the tag must come within the hourly reach, not 26 away.
    expect(retestReach(26, hours)).toBeCloseTo(POTTER_CONFIG.readyAtr * 2, 5);
    // A box narrower than the confirming candles keeps its own reach.
    expect(retestReach(0.5, hours)).toBeCloseTo(POTTER_CONFIG.readyAtr * 0.5, 5);
  });
});
