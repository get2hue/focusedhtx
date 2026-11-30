import { describe, expect, it } from "vitest";
import {
  calculateEma,
  classifySession,
  computeTightCandleRange,
  layoutAxisTags,
  type Candle,
} from "@/lib/chart-math";

function makeCandle(low: number, high: number, close = (low + high) / 2): Candle {
  return {
    time: 600,
    label: "10:00",
    dayOffset: 0,
    session: "regular",
    open: low,
    high,
    low,
    close,
    volume: 100000,
  };
}

describe("chart-math", () => {
  it("auto-scales Y-axis tightly to visible candles with 2.5% padding only", () => {
    const candles = [makeCandle(500, 502), makeCandle(510, 514), makeCandle(512, 520)];
    const range = computeTightCandleRange(candles, 1, 2, 0.025);
    // Visible min = 510, max = 520, span = 10, 2.5% pad = 0.25 each side
    expect(range.min).toBeCloseTo(509.75, 4);
    expect(range.max).toBeCloseTo(520.25, 4);
  });

  it("clips distant levels at the chart edge while preserving their right-axis tags", () => {
    const range = { min: 514, max: 518, span: 4 };
    const tags = layoutAxisTags(
      [
        { id: "curr", label: "QQQ", price: 516, color: "#089981", priority: 10 },
        { id: "pdl", label: "PDL", price: 505, color: "#9c27b0", priority: 7 },
        { id: "target", label: "PMH", price: 525, color: "#e53935", priority: 8 },
      ],
      range,
      0,
      400,
      18,
    );

    const pmh = tags.find((t) => t.id === "target");
    const pdl = tags.find((t) => t.id === "pdl");
    const curr = tags.find((t) => t.id === "curr");

    expect(pmh?.clipped).toBe("top");
    expect(pdl?.clipped).toBe("bottom");
    expect(curr?.clipped).toBeNull();
    expect(pmh!.y).toBeGreaterThanOrEqual(11);
    expect(pdl!.y).toBeLessThanOrEqual(389);
  });

  it("computes EMA accurately for a constant and trending series", () => {
    const flat = calculateEma([100, 100, 100, 100], 13);
    expect(flat[3]).toBeCloseTo(100, 5);

    const rising = calculateEma([100, 110, 120], 13);
    expect(rising[1]).toBeCloseTo(100 + (10 * 2) / 14, 5);
  });

  it("classifies premarket, regular session, and after-hours around 09:30 and 16:00 ET", () => {
    expect(classifySession(9 * 60 + 29)).toBe("premarket");
    expect(classifySession(9 * 60 + 30)).toBe("regular");
    expect(classifySession(15 * 60 + 59)).toBe("regular");
    expect(classifySession(16 * 60)).toBe("afterhours");
  });
});