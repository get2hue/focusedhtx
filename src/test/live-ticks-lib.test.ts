import { describe, expect, it } from "vitest";
import { foldTick, regularHours, TICK_MS, type Tick } from "@/lib/live-ticks";

// Tue Dec 22 2026 10:00:00 New York time.
const T = Date.UTC(2026, 11, 22, 15, 0, 0) / 1000;
const bars = [{ t: T, o: 100, h: 100.4, l: 99.9, c: 100.2 }, { t: T + 300, o: 100.2, h: 100.3, l: 100.1, c: 100.25 }];
const tick = (p: number, t: number, got = 2000): Tick => ({ p, t, got });

describe("live ticks on the React charts", () => {
  it("asks for a new price every few seconds", () => { expect(TICK_MS).toBeLessThanOrEqual(5000); });

  it("moves the forming candle's close and stretches its wick", () => {
    const out = foldTick(bars, tick(100.05, T + 420), 300, 1000);
    expect(out).toHaveLength(2);
    expect(out[1]).toEqual({ t: T + 300, o: 100.2, h: 100.3, l: 100.05, c: 100.05 });
    expect(bars[1]?.c).toBe(100.25);
  });

  it("starts the next candle at the first price after the last one closed", () => {
    const out = foldTick(bars, tick(100.5, T + 610), 300, 1000);
    expect(out[2]).toEqual({ t: T + 600, o: 100.5, h: 100.5, l: 100.5, c: 100.5 });
  });

  it("ignores a price older than the download, a stray print, another day and prices outside the session", () => {
    expect(foldTick(bars, tick(100.5, T + 420, 500), 300, 1000)).toBe(bars);
    expect(foldTick(bars, tick(103, T + 420), 300, 1000)).toBe(bars);
    expect(foldTick(bars, tick(100.5, T + 86400), 300, 1000)).toBe(bars);
    expect(foldTick(bars, tick(100.5, T + 7 * 3600), 300, 1000)).toBe(bars);
    expect(regularHours(T)).toBe(true);
    expect(regularHours(T - 3600)).toBe(false);
  });
});
