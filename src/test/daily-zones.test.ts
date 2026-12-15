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
// Yesterday: high 105 on the 3rd candle (next body top 103.5), low 98 on the last candle (own body bottom 98.6).
const yesterday = session("2026-12-14", [[100, 101, 99.5, 100.5], [100.5, 102, 100, 101.5], [101.5, 105, 101, 104], [103.5, 104, 102, 102.5], ...flat(101, 3), [100, 100.5, 98, 98.6]]);
const TODAY = "2026-12-15";

describe.each([["Focused", inline.dailyZones], ["Combined", shared.dailyZones]])("%s daily zones", (_name, dailyZones) => {
  const pd = (rows: number[][], before: ZBar[] = []) => dailyZones([...before, ...yesterday, ...session(TODAY, rows)], TODAY);

  it("yesterday's high: wick of the highest candle down to the next candle's body top", () => {
    const [pdh] = pd([]);
    expect(pdh).toMatchObject({ kind: "R", map: true, top: 105, bottom: 103.5, t: yesterday[2]!.t, broken: false });
  });
  it("yesterday's low on the session's last candle uses its own body when no after-hours candle follows", () => {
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
  it("a 15-minute close beyond the wick edge breaks the zone and flips its role; the box does not move", () => {
    const [pdh, pdl] = pd([[104, 106, 103.8, 105.4]]);
    expect(pdh).toMatchObject({ broken: true, role: "S", top: 105, bottom: 103.5 });
    expect(pdl).toMatchObject({ broken: false, role: "S" });
  });
  it("a close back inside a broken zone makes it live again in its flipped role", () => {
    const [pdh] = pd([[104, 106, 103.8, 105.4], [105.4, 105.6, 104, 104.2]]);
    expect(pdh).toMatchObject({ broken: false, role: "S", kind: "R" });
  });
  it("a rejection above yesterday's high becomes a target zone once two candles after it have closed", () => {
    const rows = [[105.5, 106, 105.2, 105.8], [105.8, 106.5, 105.6, 106.2], [106.2, 108, 106, 107], [106.8, 107.2, 106.4, 106.5]];
    expect(pd(rows)).toHaveLength(2);
    const zones = pd([...rows, [106.5, 106.9, 106.1, 106.3]]);
    expect(zones).toHaveLength(3);
    expect(zones[2]).toMatchObject({ kind: "R", map: false, top: 108, bottom: 106.8, broken: false });
  });
  it("a swing inside yesterday's range is not a target zone", () => {
    expect(pd([[101, 101.5, 100.8, 101.2], [101.2, 102, 101, 101.8], [101.8, 104.5, 101.6, 103], [103, 103.4, 102.5, 102.8], [102.8, 103, 102.2, 102.4]])).toHaveLength(2);
  });
  // An older session, both swings outside yesterday's range: a rejection at 110 and a bounce at 95.
  const older = (day: string, high = 110) => session(day, [[107, 107.5, 106.5, 107], [107, 108, 106.8, 107.8], [107.8, high, 107.5, 109], [108.6, 109, 108, 108.2], [108, 108.4, 96.5, 97], [97, 97.3, 96.4, 96.6], [96.6, 96.8, 95, 96], [96.2, 97, 96, 96.8], [96.8, 99, 96.6, 98.8], [98.8, 100.5, 98.6, 100.2]]);
  it("extended hours on: the candle after the session's last one is the first after-hours candle", () => {
    const y = yesterday.map((b, i) => (i === 7 ? { ...b, next: { o: 98.7, c: 99.4 } } : b));
    const [, pdl] = dailyZones([...y], TODAY);
    expect(pdl).toMatchObject({ kind: "S", top: 98.7, bottom: 98 });
  });
  it("draws only the nearest target zone above and the nearest below the price", () => {
    // Two older sessions leave rejections at 110 and 113.5 and bounces at 95 and 92; the price is 98.6.
    const far = session("2026-12-08", [[111, 111.5, 110.6, 111], [111, 112, 110.8, 111.8], [111.8, 113.5, 111.5, 112.6], [112.2, 112.5, 111.8, 112], [112, 112.2, 93.5, 94], [94, 94.3, 93.4, 93.6], [93.6, 93.8, 92, 93], [93.2, 94, 93, 93.8], [93.8, 96, 93.6, 95.8], [95.8, 97.5, 95.6, 97.2]]);
    const zones = pd([], [...far, ...older("2026-12-10")]);
    expect(zones.slice(2).map((z) => [z.kind, z.top, z.bottom])).toEqual([["R", 110, 108.6], ["S", 96.2, 95]]);
  });
  it("keeps unbroken target zones from older sessions", () => {
    const zones = pd([], older("2026-12-10"));
    expect(zones.slice(2).map((z) => [z.kind, z.top, z.bottom])).toEqual([["R", 110, 108.6], ["S", 96.2, 95]]);
  });
  it("drops a target zone broken before today's open, keeps one that breaks today (flipped)", () => {
    const brokeEarlier = session("2026-12-11", [...flat(109, 2), [109, 111.2, 108.8, 110.6], [110.6, 110.8, 104, 104.5], ...flat(101, 3)]);
    expect(pd([], [...older("2026-12-10"), ...brokeEarlier]).slice(2).map((z) => z.top)).not.toContain(110);
    const today = pd([[105, 111, 104.8, 110.5]], older("2026-12-10"));
    expect(today.find((z) => z.top === 110)).toMatchObject({ kind: "R", role: "S", broken: true });
  });
  it("never stacks overlapping live zones on one side: the newer one stays", () => {
    const zones = pd([], [...older("2026-12-09"), ...older("2026-12-10", 109.5)]);
    const res = zones.slice(2).filter((z) => z.kind === "R");
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ top: 109.5, t: older("2026-12-10", 109.5)[2]!.t });
  });
  it("the exchange's official high and low are the map zones' wick edges and yesterday's range", () => {
    const bars = [...yesterday, ...session(TODAY, [[104, 105.05, 103.8, 104.5], [104.5, 105.02, 104, 104.2], [104.2, 105.08, 104, 104.6], [104.6, 104.9, 104, 104.3], [104.3, 104.6, 104, 104.2]])];
    const [pdh, pdl, ...targets] = dailyZones(bars, TODAY, { high: 105.1, low: 97.96 });
    expect([pdh!.top, pdh!.bottom, pdl!.top, pdl!.bottom]).toEqual([105.1, 103.5, 98.6, 97.96]);
    // 105.08 stands out, but it is under the official high: no target zone.
    expect(targets).toHaveLength(0);
    expect(dailyZones(bars, TODAY).slice(2)).toHaveLength(1);
  });
  it("draws nothing without a finished session before today", () => {
    expect(dailyZones(session(TODAY, flat(100, 5)), TODAY)).toEqual([]);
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
