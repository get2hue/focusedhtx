// Zoom and pan for the React-page charts. Mirrors the CHART_VIEW block of the Focused dashboard file:
// a view only ever narrows the default range, never reaches past its first or last slot.
export type ChartView = { startIndex: number; endIndex: number };

export const MIN_VIEW_BARS = 8;

export function clampView(vp: ChartView, def: ChartView): ChartView {
  const full = def.endIndex - def.startIndex;
  const span = Math.max(Math.min(full, MIN_VIEW_BARS - 1), Math.min(full, vp.endIndex - vp.startIndex));
  const start = Math.max(def.startIndex, Math.min(def.endIndex - span, vp.startIndex));
  return { startIndex: start, endIndex: start + span };
}

export function isDefaultView(vp: ChartView | null, def: ChartView | null): boolean {
  return !!vp && !!def && Math.abs(vp.startIndex - def.startIndex) < 1e-6 && Math.abs(vp.endIndex - def.endIndex) < 1e-6;
}

/** factor > 1 zooms in. The slot under `anchor` (the cursor, or the middle for the buttons) stays where it is. */
export function zoomView(vp: ChartView, def: ChartView, factor: number, anchor?: number): ChartView {
  const span = vp.endIndex - vp.startIndex;
  if (!(span > 0) || !(factor > 0)) return clampView(vp, def);
  const a = anchor != null && Number.isFinite(anchor) ? Math.max(vp.startIndex, Math.min(vp.endIndex, anchor)) : (vp.startIndex + vp.endIndex) / 2;
  const next = clampView({ startIndex: 0, endIndex: span / factor }, { startIndex: 0, endIndex: def.endIndex - def.startIndex });
  const nextSpan = next.endIndex - next.startIndex;
  const start = a - (a - vp.startIndex) * (nextSpan / span);
  return clampView({ startIndex: start, endIndex: start + nextSpan }, def);
}

export function panView(vp: ChartView, def: ChartView, bars: number): ChartView {
  return clampView({ startIndex: vp.startIndex + bars, endIndex: vp.endIndex + bars }, def);
}

/** New prices: an untouched view keeps the whole day; a zoomed one stays put, or follows the newest candle from the right edge. */
export function followView(vp: ChartView | null, oldDef: ChartView | null, newDef: ChartView): ChartView {
  if (!vp || !oldDef || isDefaultView(vp, oldDef)) return { startIndex: newDef.startIndex, endIndex: newDef.endIndex };
  const shift = vp.endIndex >= oldDef.endIndex - 1e-6 ? newDef.endIndex - vp.endIndex : 0;
  return clampView({ startIndex: vp.startIndex + shift, endIndex: vp.endIndex + shift }, newDef);
}

/** A new candle size keeps the same relative zoom and position instead of resetting to the whole chart. */
export function remapView(vp: ChartView, oldDef: ChartView, newDef: ChartView): ChartView {
  if (isDefaultView(vp, oldDef)) return { startIndex: newDef.startIndex, endIndex: newDef.endIndex };
  const oldFull = oldDef.endIndex - oldDef.startIndex, newFull = newDef.endIndex - newDef.startIndex;
  if (!(oldFull > 0) || !(newFull > 0)) return { startIndex: newDef.startIndex, endIndex: newDef.endIndex };
  const oldSpan = vp.endIndex - vp.startIndex;
  const span = Math.max(Math.min(newFull, MIN_VIEW_BARS - 1), Math.min(newFull, newFull * (oldSpan / oldFull)));
  const centre = ((vp.startIndex + vp.endIndex) / 2 - oldDef.startIndex) / oldFull;
  const atLeft = Math.abs(vp.startIndex - oldDef.startIndex) < 1e-6, atRight = Math.abs(vp.endIndex - oldDef.endIndex) < 1e-6;
  const start = atLeft ? newDef.startIndex : atRight ? newDef.endIndex - span : newDef.startIndex + centre * newFull - span / 2;
  return clampView({ startIndex: start, endIndex: start + span }, newDef);
}

/** How far the price scale may be stretched (taller candles) or squeezed (flatter candles) by dragging it. */
export const MIN_STRETCH = 0.25, MAX_STRETCH = 8;
export function clampStretch(factor: number): number {
  return Number.isFinite(factor) ? Math.max(MIN_STRETCH, Math.min(MAX_STRETCH, factor)) : 1;
}
/** The price range to draw: factor 1 is the range as given, 2 shows half of it around its middle (candles twice as tall). */
export function stretchRange(lo: number, hi: number, factor: number): [number, number] {
  const mid = (lo + hi) / 2, half = (hi - lo) / 2 / clampStretch(factor);
  return [mid - half, mid + half];
}
