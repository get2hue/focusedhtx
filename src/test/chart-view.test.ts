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
  remapView: (vp: View, oldDef: View, newDef: View) => View;
};
const inline = new Function(`${source}; return { clampView, zoomView, panView, followView, isDefaultView, remapView };`)() as Fns;

const day: View = { startIndex: 0, endIndex: 25 }; // 26 fifteen-minute candles

describe.each([["Focused", inline], ["EllyD", shared as Fns]])("%s chart zoom and pan", (_name, { clampView, zoomView, panView, followView, isDefaultView }) => {
  it("zooms out past the whole day, up to three times as many slots, keeping the day in view", () => {
    const out = zoomView(day, day, 1 / 1.5);
    expect(out.endIndex - out.startIndex).toBeCloseTo(37.5);
    expect(out.startIndex).toBeLessThanOrEqual(0);
    expect(out.endIndex).toBeGreaterThanOrEqual(25);
    const most = zoomView(day, day, 1 / 100);
    expect(most.endIndex - most.startIndex).toBe(75);
  });
  it("never pans past the day's first or last candle", () => {
    const zoomed = zoomView(day, day, 2);
    expect(panView(zoomed, day, -100).startIndex).toBe(0);
    expect(panView(zoomed, day, 100).endIndex).toBe(25);
    expect(panView(day, day, 5)).toEqual(day);
    const out = zoomView(day, day, 1 / 2);
    expect(panView(out, day, 100).startIndex).toBe(0);
    expect(panView(out, day, -100).endIndex).toBe(25);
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
    expect(isDefaultView(clampView({ startIndex: 0, endIndex: 25 }, day), day)).toBe(true);
    expect(clampView({ startIndex: -40, endIndex: 90 }, day)).toEqual({ startIndex: -40, endIndex: 35 });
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

describe.each([["Focused", inline], ["Combined", shared]])("%s candle-size changes", (_name, { remapView }) => {
  it("keeps the relative zoom and position when the new size has fewer candles", () => {
    const fiveMinute: View = { startIndex: 0, endIndex: 79 }, fifteenMinute: View = { startIndex: 0, endIndex: 25 };
    const middle = remapView({ startIndex: 19.75, endIndex: 59.25 }, fiveMinute, fifteenMinute);
    expect(middle.endIndex - middle.startIndex).toBeCloseTo(12.5);
    expect(middle.startIndex).toBeCloseTo(6.25);
    expect(remapView({ startIndex: 39.5, endIndex: 79 }, fiveMinute, fifteenMinute)).toEqual({ startIndex: 12.5, endIndex: 25 });
  });
});

describe.each([["Focused", inline], ["Combined", shared]])("%s zoomed-out timeframe", (_name, { remapView, followView, zoomView }) => {
  it("preserves the expanded view across timeframe changes and new prices", () => {
    const out = zoomView(day, day, 1 / 2);
    const mapped = remapView(out, day, { startIndex: 0, endIndex: 79 });
    expect(mapped.endIndex - mapped.startIndex).toBeCloseTo(158);
    const updated = followView(out, day, { startIndex: 0, endIndex: 26 });
    expect(updated.endIndex - updated.startIndex).toBeCloseTo(50);
  });
});

describe("Focused timeframe control", () => {
  it.each([true, false])("keeps zoom and position through 15m/5m/2m switches (unlocked=%s)", (zoomOn) => {
    const series = { "15m": { defaultStart: 0, defaultEnd: 25 }, "5m": { defaultStart: 0, defaultEnd: 79 }, "2m": { defaultStart: 0, defaultEnd: 199 } };
    const t = {
      tf: "15m", zoomOn, analysis: { series },
      viewDef: { startIndex: 0, endIndex: 25 }, viewport: { startIndex: 6.25, endIndex: 18.75 },
      crosshair: {}, drag: {},
      dom: { panel: { classList: { toggle: () => {} }, querySelectorAll: () => [] } },
    };
    const handler = html.split("function setPanelTf(sym, tf) {")[1]?.split("function buildPanel")[0] ?? "";
    const setTf = new Function("state", "chartSeries", "updateZoomUi", "redrawPanel", `${source}; function setPanelTf(sym, tf) {${handler}; return setPanelTf;`)(
      { tickers: { SPY: t } }, (a: typeof t.analysis, tf: keyof typeof series) => a.series[tf], () => {}, () => {},
    ) as (sym: string, tf: string) => void;
    for (const tf of ["5m", "2m", "15m"] as const) {
      setTf("SPY", tf);
      const full = series[tf].defaultEnd;
      expect(t.viewport.startIndex / full).toBeCloseTo(0.25);
      expect(t.viewport.endIndex / full).toBeCloseTo(0.75);
      expect(t.zoomOn).toBe(zoomOn);
      expect(t.crosshair).toBeNull();
      expect(t.drag).toBeNull();
    }
  });
});
