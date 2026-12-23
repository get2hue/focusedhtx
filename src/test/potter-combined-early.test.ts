import { describe, expect, it } from "vitest";
import { potterView } from "@/lib/trio";
import type { Bar } from "@/lib/potter/engine";

describe("Combined Potter early boxes", () => {
  it.each([15, 30, 45])("shows the unproven box on %i-minute candles without firing it", (minutes) => {
    const prices = [...Array<number>(30).fill(120), 119, 114, 109, 104, 100, 100.4, 100.8, 100.2, 100.6, 100.1, 100.3, 100.5];
    const start = Date.UTC(2026, 11, 22, 14) / 1000;
    const steps = minutes / 5;
    const bars: Bar[] = prices.flatMap((c, i) => Array.from({ length: steps }, (_, k) => {
      const prev = prices[i - 1] ?? c;
      const o = prev + (c - prev) * k / steps, close = prev + (c - prev) * (k + 1) / steps;
      return { t: start + i * minutes * 60 + k * 300, o, c: close, h: Math.max(o, close) + 0.05, l: Math.min(o, close) - 0.05 };
    }));
    const end = start + prices.length * minutes * 60;
    bars.push({ t: end, o: 100.5, c: 103.8, h: 103.85, l: 100.45 });
    const view = potterView("TEST", bars, minutes, end + 60);
    expect(view.state).toBe("BOX");
    expect(view.box?.topTouches).toBe(1);
    expect(view.signal?.status).toBe("WATCH");
    expect(view.signal?.flags).toContain("Early box — unproven walls (1 top / 3 floor bounces)");
    expect(view.signal?.triggerTf).toBe("15m");
  });
});