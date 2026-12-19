import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as shared from "@/lib/zones";
import type { ZBar, Zone } from "@/lib/zones";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*DAILY_ZONES_START*/")[1]?.split("/*DAILY_ZONES_END*/")[0] ?? "";
const inline = new Function(`${source}; return { dailyZones };`)() as { dailyZones: typeof shared.dailyZones };

/** A session of 15-minute candles from [open, high, low, close] rows. */
const session = (day: string, rows: number[][]): ZBar[] => rows.map(([o, h, l, c], i) => ({ t: Date.parse(`${day}T14:30:00Z`) / 1000 + i * 900, o: o!, h: h!, l: l!, c: c!, day }));
const flat = (p: number, n: number) => Array.from({ length: n }, () => [p, p + 0.2, p - 0.2, p]);
// Yesterday: high 105 on the 3rd candle (its body top 104), low 98 on the last candle (its body bottom 98.6).
const yesterday = session("2026-12-14", [[100, 101, 99.5, 100.5], [100.5, 102, 100, 101.5], [101.5, 105, 101, 104], [103.5, 104, 102, 102.5], ...flat(101, 3), [100, 100.5, 98, 98.6]]);
const TODAY = "2026-12-15";

describe.each([["Focused", inline.dailyZones], ["Combined", shared.dailyZones]])("%s daily zones", (_name, dailyZones) => {
  const pd = (rows: number[][], before: ZBar[] = []) => dailyZones([...before, ...yesterday, ...session(TODAY, rows)], TODAY);
  const box = (z: Zone) => [z.kind, z.top, z.bottom];

  it("yesterday's high: the highest wick down to that candle's own body", () => {
    const [pdh] = pd([]);
    expect(pdh).toMatchObject({ kind: "R", map: true, top: 105, bottom: 104, t: yesterday[2]!.t, broken: false });
  });
  it("yesterday's low: the lowest wick up to that candle's own body", () => {
    const [, pdl] = pd([]);
    expect(pdl).toMatchObject({ kind: "S", map: true, top: 98.6, bottom: 98, t: yesterday[7]!.t });
  });
  it("a body edge at the wick leaves a zone 0.05% tall inside it", () => {
    const y = session("2026-12-14", [[100, 105, 100, 105], [105, 105, 103, 104], ...flat(102, 4)]);
    const [pdh] = dailyZones(y, TODAY);
    expect(pdh!.top).toBe(105);
    expect(pdh!.bottom).toBeCloseTo(105 * 0.9995, 6);
  });
  it("a wick through the zone with the body back inside leaves it live", () => {
    const [pdh] = pd([[104, 106, 103.8, 104.5]]);
    expect(pdh).toMatchObject({ broken: false, role: "R" });
  });
  it("a 15-minute close beyond the wick edge breaks the zone and flips its role; yesterday's box stays and does not move", () => {
    const [pdh, pdl] = pd([[104, 106, 103.8, 105.4]]);
    expect(pdh).toMatchObject({ broken: true, role: "S", top: 105, bottom: 104 });
    expect(pdl).toMatchObject({ broken: false, role: "S" });
  });
  it("a close back inside a broken zone makes it live again in its flipped role", () => {
    const [pdh] = pd([[104, 106, 103.8, 105.4], [105.4, 105.6, 104, 104.2]]);
    expect(pdh).toMatchObject({ broken: false, role: "S", kind: "R" });
  });
  it("today's own swings make no zone", () => {
    expect(pd([[105.5, 106, 105.2, 105.8], [105.8, 106.5, 105.6, 106.2], [106.2, 108, 106, 107], [106.8, 107.2, 106.4, 106.5], [106.5, 106.9, 106.1, 106.3]])).toHaveLength(2);
  });
  // An older session: high 110 (body top 109), low 95 (body bottom 96), closing at 100.2.
  const older = (day: string, high = 110) => session(day, [[107, 107.5, 106.5, 107], [107, 108, 106.8, 107.8], [107.8, high, 107.5, 109], [108.6, 109, 108, 108.2], [108, 108.4, 96.5, 97], [97, 97.3, 96.4, 96.6], [96.6, 96.8, 95, 96], [96.2, 97, 96, 96.8], [96.8, 99, 96.6, 98.8], [98.8, 100.5, 98.6, 100.2]]);
  it("an older session's high and low stay while no candle has closed over them", () => {
    expect(pd([], older("2026-12-10")).slice(2).map(box)).toEqual([["R", 110, 109], ["S", 96, 95]]);
  });
  it("only a session's extreme candles make zones, not its smaller swings", () => {
    expect(pd([], older("2026-12-10"))).toHaveLength(4);
  });
  it("an older zone a candle closed over before today is gone; one closed over today stays, flipped", () => {
    const closedOver = session("2026-12-11", [...flat(109, 2), [109, 110.9, 108.8, 110.6], [110.6, 110.8, 104, 104.5], ...flat(101, 3)]);
    const tops = pd([], [...older("2026-12-10"), ...closedOver]).slice(2).map((z) => z.top);
    expect(tops).not.toContain(110);
    expect(tops).toContain(110.9);
    const today = pd([[105, 111, 104.8, 110.5]], older("2026-12-10"));
    expect(today.find((z) => z.top === 110)).toMatchObject({ kind: "R", role: "S", broken: true });
  });
  it("a wick over an older zone without a close over it leaves it in place", () => {
    const wicked = session("2026-12-11", [...flat(109, 2), [109, 110.5, 108.8, 109.2], ...flat(101, 4)]);
    expect(pd([], [...older("2026-12-10"), ...wicked]).slice(2).map((z) => z.top)).toContain(110);
  });
  it("the exchange's official high and low are yesterday's wick edges", () => {
    const [pdh, pdl] = dailyZones([...yesterday], TODAY, { high: 105.1, low: 97.96 });
    expect([pdh!.top, pdh!.bottom, pdl!.top, pdl!.bottom]).toEqual([105.1, 104, 98.6, 97.96]);
  });
  it("draws nothing without a finished session before today", () => {
    expect(dailyZones(session(TODAY, flat(100, 5)), TODAY)).toEqual([]);
  });
  it("retires yesterday's crossed zone at the session close, even after a return inside", () => {
    const bars = [...yesterday, ...session(TODAY, [[104, 106, 103.8, 105.4], [105.4, 105.6, 104, 104.2]])];
    expect(dailyZones(bars, TODAY, {}, false).find(z => z.top === 105)).toMatchObject({ wasBroken: true });
    expect(dailyZones(bars, TODAY, {}, true).some(z => z.top === 105)).toBe(false);
    expect(dailyZones(bars, TODAY, {}, true).some(z => z.bottom === 98)).toBe(true);
  });
  it("retires older crossed zones and support breaks at the close, but never wick-only touches", () => {
    const bars = [...older("2026-12-10"), ...yesterday, ...session(TODAY, [[105, 111, 104, 110.5], [110.5, 111, 94, 94.5]])];
    const done = dailyZones(bars, TODAY, {}, true);
    expect(done.some(z => z.top === 110 || z.bottom === 95 || z.bottom === 98)).toBe(false);
    const wicked = [...yesterday, ...session(TODAY, [[104, 106, 97, 104.5]])];
    expect(dailyZones(wicked, TODAY, {}, true)).toHaveLength(2);
  });
});

it("both copies of the rules agree on a long random walk", () => {
  let seed = 7, p = 100;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const bars: ZBar[] = [];
  for (let d = 1; d <= 25; d++) {
    const day = `2026-11-${String(d).padStart(2, "0")}`;
    bars.push(...session(day, Array.from({ length: 26 }, () => { const o = p, c = o + (rnd() - 0.5) * 1.6; p = c; return [o, Math.max(o, c) + rnd() * 0.5, Math.min(o, c) - rnd() * 0.5, c]; })));
  }
  const a = inline.dailyZones(bars, "2026-11-25"), b = shared.dailyZones(bars, "2026-11-25");
  expect(a.length).toBeGreaterThan(3);
  expect(a).toEqual(b);
});
