import { describe, expect, it } from "vitest";
import { liveBars } from "@/lib/potter/live";

// Tue Dec 22 2026 10:00 ET = 15:00 UTC.
const T = Date.UTC(2026, 11, 22, 15, 0) / 1000;
const bar = (t: number, c: number) => ({ t, end: t + 1800, o: c, h: c + 1, l: c - 1, c });
const closed = [bar(T - 3600, 100), bar(T - 1800, 101)];
const forming = { ...bar(T, 101.5) };

describe("Potter live candles", () => {
  it("draws the forming candle after the closed ones and folds the newest price into it", () => {
    const out = liveBars(closed, forming, { p: 103, t: T + 600, got: 0 });
    expect(out).toHaveLength(3);
    expect(out[2]).toMatchObject({ t: T, o: 101.5, h: 103, l: 100.5, c: 103 });
    expect(closed).toHaveLength(2);
    expect(forming.c).toBe(101.5);
  });
  it("opens the next candle once the forming one's time is up", () => {
    const out = liveBars(closed, forming, { p: 102, t: T + 1900, got: 0 });
    expect(out).toHaveLength(4);
    expect(out[3]).toMatchObject({ t: T + 1800, o: 102, h: 102, l: 102, c: 102 });
  });
  it("ignores a stray print, an after-hours price and a price older than the candles", () => {
    expect(liveBars(closed, forming, { p: 110, t: T + 600, got: 0 }).at(-1)).toBe(forming);
    expect(liveBars(closed, forming, { p: 102, t: T + 8 * 3600, got: 0 }).at(-1)).toBe(forming);
    expect(liveBars(closed, forming, { p: 102, t: T - 60, got: 0 }).at(-1)).toBe(forming);
  });
  it("shows only the closed candles when there is nothing newer", () => {
    expect(liveBars(closed, undefined, undefined)).toBe(closed);
  });
});
