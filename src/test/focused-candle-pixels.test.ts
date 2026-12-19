import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*CANDLE_PIXELS_START*/")[1]?.split("/*CANDLE_PIXELS_END*/")[0] ?? "";
const candlePixels = new Function(`${source}; return candlePixels;`)() as (slot: number, dpr: number, outline: boolean) => { bodyPx: number; borderX: number; wickPx: number };
describe("full-session dense candle geometry", () => {
  it.each([1, 1.5, 2, 3])("keeps a coloured body inside its slot at %fx", dpr => {
    for (const slot of [1.1, 1.4, 2, 3.5, 4.9, 8, 12]) {
      const g = candlePixels(slot, dpr, true);
      expect(g.bodyPx).toBeGreaterThan(0);
      expect(g.bodyPx).toBeLessThanOrEqual(Math.max(1, Math.floor(slot * dpr) - 1));
      expect(g.bodyPx - 2 * g.borderX).toBeGreaterThan(0);
      expect(g.wickPx).toBeLessThanOrEqual(g.bodyPx);
      expect(Number.isInteger(g.bodyPx)).toBe(true);
    }
  });
  it("uses a one-screen-pixel wick and outline for dense candles", () => {
    expect(candlePixels(3.5, 2, true)).toMatchObject({ borderX: 1, wickPx: 1 });
    expect(candlePixels(1.4, 1, true).borderX).toBe(0);
  });
  it("never makes a roomier candle thinner than a more packed one", () => {
    for (const dpr of [1, 2, 3]) {
      let last = 0;
      for (let slot = 1; slot <= 14; slot += 0.1) {
        const body = candlePixels(slot, dpr, true).bodyPx;
        expect(body).toBeGreaterThanOrEqual(last - 1);
        last = body;
      }
    }
  });
});
