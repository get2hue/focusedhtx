import { describe, expect, it } from "vitest";
import { boxMap, boxRead } from "@/lib/potter/box-map";
import { analyzeTf, type ScanResult, type TfBar } from "@/lib/potter/engine";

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
// Three bounces a side between 100 and 110 (cost basis 105), then price walks to `end`.
const scan = (ticker: string, end: number): ScanResult => {
  const bars = walk([80, 110, 100, 110, 100, 110, 100, 110, 100, end]);
  const live = bars[bars.length - 1]!.c;
  const d = analyzeTf(ticker, "1H", bars, live);
  return { signals: d.signal ? [d.signal] : [], summary: { ticker, state: "", position: "", nearest: "", price: live, top: null, cb: null, floor: null }, byTf: [d] };
};

describe("Potter box map", () => {
  it("places price above or below cost basis inside the box", () => {
    const up = boxRead(scan("UP", 108), "1H", ["1H", "2H"]);
    expect(up.group).toBe("UP");
    expect(up.cb).toBeCloseTo(105, 0);
    expect(up.at).toBeGreaterThan(0.5);
    expect(up.at).toBeLessThan(1);
    expect(up.stack).toEqual([{ tf: "1H", lean: "UP" }, { tf: "2H", lean: "NONE" }]);
    expect(boxRead(scan("DN", 102), "1H", ["1H"]).group).toBe("DOWN");
  });
  it("lists a ticker sitting on cost basis under its side of cost basis and names that line", () => {
    const r = boxRead(scan("CB", 105), "1H", ["1H"]);
    expect(r.zone).toBe("AT_CB");
    expect(r.group).toBe("UP");
    expect(boxRead(scan("CB", 104), "1H", ["1H"]).group).toBe("DOWN");
    // Only the walls are "at a line".
    expect(boxRead(scan("TOP", 110), "1H", ["1H"]).group).toBe("LINE");
    expect(boxRead(scan("FLR", 100), "1H", ["1H"]).group).toBe("LINE");
    expect(r.line?.name).toBe("cost basis");
  });
  it("words the plan from the engine's own signal", () => {
    // At the floor of a box whose empty space is below: the put level is armed.
    const s = scan("FL", 100), r = boxRead(s, "1H", ["1H"]);
    expect(r.signal).not.toBeNull();
    expect(r.plan.startsWith(r.signal!.reason)).toBe(true);
  });
  it("has nothing to trade without a box on the timeframe", () => {
    const r = boxRead(scan("X", 108), "4H", ["4H"]);
    expect(r.group).toBe("NONE");
    expect(r.plan).toMatch(/No box on the 4H/);
  });
  it("lists each group closest to a line first", () => {
    const map = boxMap([scan("FAR", 107), scan("NEAR", 109)], "1H", ["1H"]);
    expect(map.UP.map((r) => r.ticker)).toEqual(["NEAR", "FAR"]);
  });
});
