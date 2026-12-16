import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as shared from "@/lib/chart-view";

type View = { startIndex: number; endIndex: number };
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*CHART_VIEW_START*/")[1]?.split("/*CHART_VIEW_END*/")[0] ?? "";
type Fns = {
  clampView: (vp: View, def: View) => View;
  zoomView: (vp: View, def: View, factor: number, anchor?: number) => View;
  panView: (vp: View, def: View, bars: number) => View;
  followView: (vp: View | null, oldDef: View | null, newDef: View) => View;
  isDefaultView: (vp: View, def: View) => boolean;
};
const inline = new Function(`${source}; return { clampView, zoomView, panView, followView, isDefaultView };`)() as Fns;

const day: View = { startIndex: 0, endIndex: 25 }; // 26 fifteen-minute candles

describe.each([["Focused", inline], ["EllyD", shared as Fns]])("%s chart zoom and pan", (_name, { clampView, zoomView, panView, followView, isDefaultView }) => {
  it("never zooms out past the whole day", () => {
    expect(zoomView(day, day, 1 / 3)).toEqual(day);
    expect(zoomView(zoomView(day, day, 2), day, 1 / 10)).toEqual(day);
  });
  it("never pans past the day's first or last candle", () => {
    const zoomed = zoomView(day, day, 2);
    expect(panView(zoomed, day, -100).startIndex).toBe(0);
    expect(panView(zoomed, day, 100).endIndex).toBe(25);
    expect(panView(day, day, 5)).toEqual(day);
  });
  it("keeps the candle under the cursor in place while zooming in", () => {
    const v = zoomView(day, day, 2, 20);
    expect((20 - v.startIndex) / (v.endIndex - v.startIndex)).toBeCloseTo(20 / 25);
    expect(v.endIndex - v.startIndex).toBeCloseTo(12.5);
  });
  it("stops zooming in at 8 candles", () => {
    const v = zoomView(day, day, 1000);
    expect(v.endIndex - v.startIndex).toBe(7);
  });
  it("reset view equals the default", () => {
    expect(isDefaultView(clampView({ startIndex: -4, endIndex: 90 }, day), day)).toBe(true);
    expect(isDefaultView(zoomView(day, day, 2), day)).toBe(false);
  });
  it("a locked or untouched chart follows new candles as the whole day", () => {
    const next: View = { startIndex: 0, endIndex: 26 };
    expect(followView(day, day, next)).toEqual(next);
    expect(followView(null, null, next)).toEqual(next);
  });
  it("a zoomed chart keeps its place through a price update, following the newest candle only from the right edge", () => {
    const next: View = { startIndex: 0, endIndex: 26 };
    expect(followView({ startIndex: 5, endIndex: 15 }, day, next)).toEqual({ startIndex: 5, endIndex: 15 });
    expect(followView({ startIndex: 15, endIndex: 25 }, day, next)).toEqual({ startIndex: 16, endIndex: 26 });
  });
});

describe("Combined candle-size changes", () => {
  it("keeps the relative zoom and position when the new size has fewer candles", () => {
    const fiveMinute: View = { startIndex: 0, endIndex: 79 }, fifteenMinute: View = { startIndex: 0, endIndex: 25 };
    const middle = shared.remapView({ startIndex: 19.75, endIndex: 59.25 }, fiveMinute, fifteenMinute);
    expect(middle.endIndex - middle.startIndex).toBeCloseTo(12.5);
    expect(middle.startIndex).toBeCloseTo(6.25);
    expect(shared.remapView({ startIndex: 39.5, endIndex: 79 }, fiveMinute, fifteenMinute)).toEqual({ startIndex: 12.5, endIndex: 25 });
  });
});
