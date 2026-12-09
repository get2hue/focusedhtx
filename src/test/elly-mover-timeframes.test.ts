import { expect, it } from "vitest";
import { MOVER_HISTORY, moverHistory, withLive } from "@/lib/elly/mover-timeframes";

// 15 regular sessions of hourly bars (09:30 … 15:30 ET, December = UTC-5), closes counting up from 1.
const DAY0 = Date.UTC(2026, 10, 16, 14, 30) / 1000;
const bars = Array.from({ length: 15 }, (_, d) => Array.from({ length: 7 }, (_, h) => {
  const c = d * 7 + h + 1;
  return { t: DAY0 + d * 86400 + h * 3600, o: c, h: c, l: c, c };
})).flat();

it("the 1hr chart reaches back about two weeks of hourly closes, not just today", () => {
  const { h1 } = moverHistory(bars);
  expect(h1).toHaveLength(MOVER_HISTORY.hourBars);
  expect(h1[0]).toBe(105 - 70 + 1);
  expect(h1.at(-1)).toBe(105);
});

it("the 4hr chart has two closes per session across the whole history", () => {
  const { h4 } = moverHistory(bars);
  expect(h4).toHaveLength(30);
  expect(h4.slice(0, 4)).toEqual([4, 7, 11, 14]);
});

it("the last point follows the live price", () => {
  expect(withLive([1, 2, 3], 9)).toEqual([1, 2, 9]);
  expect(withLive([], 9)).toEqual([]);
});
