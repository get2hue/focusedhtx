import { describe, expect, it } from "vitest";
import { closedAt, monthClose, scanTicker, toDaily, toMonthly, type Candle } from "@/lib/matty/engine";
import { nextClose } from "@/lib/matty/brief";
import { contractTerm } from "@/lib/matty/contract";
import { etOffsetSec, type Bar } from "@/lib/potter/engine";

const et = (y: number, m: number, d: number, h = 10) => {
  const stamp = Date.UTC(y, m, d, h) / 1000;
  return stamp - etOffsetSec(stamp);
};
const bar = (t: number, o: number, h: number, l: number, c: number): Bar => ({ t, o, h, l, c });

describe("Matty Monthly", () => {
  it("aggregates calendar-month OHLC, excludes the partial first month and keeps a forming month out of analysis", () => {
    const daily = toDaily([
      bar(et(2025, 11, 15), 90, 100, 80, 95),
      bar(et(2026, 0, 2), 100, 108, 98, 105),
      bar(et(2026, 0, 30), 105, 110, 97, 109),
      bar(et(2026, 1, 2), 109, 115, 107, 113),
    ]);
    const monthly = toMonthly(daily);
    expect(monthly).toHaveLength(2);
    expect(monthly[0]).toMatchObject({ o: 100, h: 110, l: 97, c: 109, end: et(2026, 0, 30, 16) });
    expect(closedAt(monthly, et(2026, 0, 30, 15))).toEqual([]);
    expect(closedAt(monthly, et(2026, 1, 2))).toEqual([monthly[0]]);
  });
  it("uses the last weekday and correct Eastern offset across leap years and DST", () => {
    expect(monthClose(et(2024, 1, 5))).toBe(et(2024, 1, 29, 16));
    expect(monthClose(et(2026, 4, 5))).toBe(et(2026, 4, 29, 16));
    expect(nextClose("M", et(2026, 2, 2))).toBe(et(2026, 2, 31, 16));
  });
  it("scans a Monthly consolidation and only fires after its Monthly close", () => {
    const cycle = [[105, 108, 104, 107], [107, 110, 106, 109], [109, 110, 104, 105], [105, 106, 102, 103], [103, 104, 100, 101], [101, 106, 100, 105]];
    const rows = [[105, 106, 104, 105], ...cycle, ...cycle, ...cycle, [105, 106, 104, 105], [105, 106, 104, 105], [105, 113, 104, 112]];
    const daily: Candle[] = rows.map((r, i) => ({ ...bar(et(2024, i, 5), r[0]!, r[1]!, r[2]!, r[3]!), end: monthClose(et(2024, i, 5)) }));
    const last = daily.at(-1)!;
    const before = scanTicker("T", daily, [], [], last.end - 1, undefined, 112);
    expect(before.signals.find((s) => s.tf === "M" && s.setup === "Box")).toMatchObject({ status: "READY", chartTf: "M", confirmTf: "M", trigger: 110 });
    const after = scanTicker("T", daily, [], [], last.end, undefined, 112);
    expect(after.signals.find((s) => s.tf === "M" && s.setup === "Box")).toMatchObject({ status: "TRIGGERED", chartTf: "M", confirmTf: "M", trigger: 110 });
    expect(after.levels.some((l) => l.tf === "M")).toBe(true);
    expect(after.signals.some((s) => s.tf === "1H" || s.tf === "15m")).toBe(false);
  });
  it("uses the Monthly swing contract floor without changing Blind Man day-trade timing", () => {
    expect(contractTerm({ setup: "Box", tf: "M", trigger: 100, t1: 101 }, 100, 2).days).toBe(60);
    expect(contractTerm({ setup: "Blind Man", tf: "M", trigger: 100, t1: null }, 100, 2).days).toBe(2);
  });
});
