import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*PIXEL_SNAP_START*/")[1]?.split("/*PIXEL_SNAP_END*/")[0] ?? "";
const pixelSnap = new Function(`${source}; return pixelSnap;`)() as (start: number, size: number, dpr: number) => { shift: number; px: number };

describe("Focused chart sits on whole screen pixels", () => {
  // Positions measured on the live page: cards start between pixels at 2x, 1.5x and 1x density.
  it.each([
    [801.328125, 320.65625, 2],
    [473.4375, 278, 2],
    [420.65625, 320.671875, 1.5],
    [40.4, 300.3, 1],
    [40, 320, 2],
  ])("start %f, size %f at %fx", (start, size, dpr) => {
    const { shift, px } = pixelSnap(start, size, dpr);
    const first = (start + shift) * dpr;
    expect(Math.abs(first - Math.round(first))).toBeLessThan(1e-6);
    expect(Number.isInteger(px)).toBe(true);
    expect(shift).toBeGreaterThanOrEqual(0);
    expect(shift * dpr).toBeLessThan(1);
    // The bitmap never reaches past its box and wastes less than one pixel of it.
    expect(first + px).toBeLessThanOrEqual((start + size) * dpr + 0.011);
    expect(first + px).toBeGreaterThan((start + size) * dpr - 1);
  });
});
