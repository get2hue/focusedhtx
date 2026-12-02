import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("  function resampleBars(")[1]?.split("  // ---------- Flag Pattern Detector")[0];
if (!source) throw new Error("Live dashboard resampler missing");

type Bar = {
  ts: number; dateKey: string; minOfDay: number; session: string;
  open: number; high: number; low: number; close: number; volume: number;
};
type Bucket = Bar & { endTs: number; barCount: number; closed: boolean };
const resampleBars = new Function("formatMinOfDay", "classifySession", `return function resampleBars(${source}`)(
  (minute: number) => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`,
  () => "regular",
) as (bars: Bar[], interval: number, closed: boolean) => Bucket[];

const bars = Array.from({ length: 10 }, (_, i): Bar => ({
  ts: 1800000000 + i * 60, dateKey: "2026-12-02", minOfDay: 570 + i,
  session: "regular", open: 100 + i, high: 102 + i, low: 99 + i,
  close: 101 + i, volume: 10,
}));

describe("Focused 5-minute chart data", () => {
  it("groups ten one-minute prices into two true 5-minute candles", () => {
    const result = resampleBars(bars, 5, true);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ minOfDay: 570, open: 100, high: 106, low: 99, close: 105, volume: 50, barCount: 5 });
    expect(result[1]).toMatchObject({ minOfDay: 575, open: 105, high: 111, low: 104, close: 110, volume: 50, barCount: 5 });
    for (const candle of result) expect(candle.endTs - candle.ts).toBe(300);
  });

  it("keeps the current 5-minute candle live before its close", () => {
    const result = resampleBars(bars.slice(0, 7), 5, false);
    expect(result[0]?.closed).toBe(true);
    expect(result[1]).toMatchObject({ minOfDay: 575, barCount: 2, closed: false, close: 107 });
  });
});