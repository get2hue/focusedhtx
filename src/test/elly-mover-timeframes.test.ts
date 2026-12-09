import { expect, it } from "vitest";
import { moverTimeframe } from "@/lib/elly/mover-timeframes";

const prices = Array.from({ length: 54 }, (_, i) => 100 + i);
const times = prices.map((_, i) => 34200 + i * 300);

it("plots one-hour closes and the current partial hour after the session open", () => {
  expect(moverTimeframe(prices, times, 1)).toEqual([100, 111, 123, 135, 147, 153]);
});

it("plots four-hour closes and the current partial four-hour period after the session open", () => {
  expect(moverTimeframe(prices, times, 4)).toEqual([100, 147, 153]);
});