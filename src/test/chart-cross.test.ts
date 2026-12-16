import { describe, expect, it } from "vitest";
import { crossStore, slotAtTime, timeAtSlot } from "@/lib/chart-cross";

// Three 15-minute candles from 09:30, then the same stretch as nine 5-minute candles.
const m15 = [0, 900, 1800].map((t) => ({ t })), m5 = Array.from({ length: 9 }, (_, i) => ({ t: i * 300 }));

describe("Combined shared pointer", () => {
  it("marks the same minute on a chart with another candle size", () => {
    // The middle of the second 15-minute candle is 22.5 minutes in: the middle of the fifth 5-minute candle.
    const t = timeAtSlot(m15, 1, 900);
    expect(t).toBe(1350);
    expect(slotAtTime(m5, t!, 300)).toBeCloseTo(4);
    // And back again from the 5-minute chart.
    expect(slotAtTime(m15, timeAtSlot(m5, 4, 300)!, 900)).toBeCloseTo(1);
  });
  it("shows no time line for a moment the other chart does not have", () => {
    expect(slotAtTime(m5, -60, 300)).toBeNull();
    expect(slotAtTime(m5, 9 * 300 + 1, 300)).toBeNull();
    expect(timeAtSlot(m15, 7, 900)).toBeNull();
  });
  it("keeps a time in a gap at the end of the candle before it", () => {
    const gap = [{ t: 0 }, { t: 5000 }];
    expect(slotAtTime(gap, 2000, 300)).toBeCloseTo(0.5);
  });
  it("tells its listeners only when the spot changes", () => {
    const s = crossStore(); let n = 0;
    const off = s.subscribe(() => { n++; });
    s.set({ t: 1, p: 2, from: "a" }); s.set({ t: 1, p: 2, from: "a" }); s.set(null); off(); s.set({ t: 3, p: 4, from: "a" });
    expect(n).toBe(2);
  });
});
