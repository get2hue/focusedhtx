export type SessionType = "premarket" | "regular" | "afterhours";

export interface Candle {
  time: number; // minutes from midnight ET for the active session day (can be negative for prior day)
  label: string; // e.g. "09:30"
  dayOffset: number; // -1 = prior day, 0 = today
  session: SessionType;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface EmaSeries {
  ema13: number[];
  ema48: number[];
  ema200: number[];
}

export interface PriceRange {
  min: number;
  max: number;
  span: number;
}

export interface AxisTagInput {
  id: string;
  label: string;
  price: number;
  color: string;
  priority: number; // higher = stays closer to exact price
  prefix?: string;
}

export interface PlacedAxisTag extends AxisTagInput {
  rawY: number;
  y: number;
  clipped: "top" | "bottom" | null;
}

export function classifySession(minuteOfDay: number): SessionType {
  if (minuteOfDay < 9 * 60 + 30) return "premarket";
  if (minuteOfDay < 16 * 60) return "regular";
  return "afterhours";
}

export function calculateEma(values: number[], period: number): number[] {
  const result: number[] = [];
  if (values.length === 0) return result;
  const k = 2 / (period + 1);
  let prev = values[0] ?? 0;
  result.push(prev);
  for (let i = 1; i < values.length; i++) {
    const v = values[i] ?? prev;
    prev = v * k + prev * (1 - k);
    result.push(prev);
  }
  return result;
}

/**
 * Tightly auto-scales Y-axis to visible candles ONLY, with 2.5% padding top and bottom.
 * Never stretches for distant levels or targets.
 */
export function computeTightCandleRange(
  candles: Candle[],
  startIdx: number,
  endIdx: number,
  paddingRatio = 0.025,
): PriceRange {
  const clampedStart = Math.max(0, Math.floor(startIdx));
  const clampedEnd = Math.min(candles.length - 1, Math.ceil(endIdx));
  let minLow = Infinity;
  let maxHigh = -Infinity;

  for (let i = clampedStart; i <= clampedEnd; i++) {
    const c = candles[i];
    if (!c) continue;
    if (c.low < minLow) minLow = c.low;
    if (c.high > maxHigh) maxHigh = c.high;
  }

  if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh)) {
    return { min: 500, max: 520, span: 20 };
  }

  const rawSpan = Math.max(maxHigh - minLow, 0.25);
  const pad = rawSpan * paddingRatio;
  const min = minLow - pad;
  const max = maxHigh + pad;
  return { min, max, span: max - min };
}

export function priceToY(price: number, range: PriceRange, plotTop: number, plotHeight: number): number {
  const ratio = (range.max - price) / range.span;
  return plotTop + ratio * plotHeight;
}

export function yToPrice(y: number, range: PriceRange, plotTop: number, plotHeight: number): number {
  const ratio = (y - plotTop) / plotHeight;
  return range.max - ratio * range.span;
}

/**
 * Computes clean price-axis gridline steps for the tight visible range.
 */
export function computePriceTicks(range: PriceRange, targetCount = 8): number[] {
  const rawStep = range.span / Math.max(targetCount, 2);
  const candidates = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10];
  const step = candidates.find((c) => c >= rawStep) ?? Math.ceil(rawStep);
  const first = Math.ceil(range.min / step) * step;
  const ticks: number[] = [];
  for (let v = first; v <= range.max + step * 0.001; v += step) {
    ticks.push(Number(v.toFixed(2)));
  }
  return ticks;
}

/**
 * Clips out-of-range level tags to the top/bottom edge of the price axis and
 * gently resolves overlaps while keeping highest-priority tags closest to exact price.
 */
export function layoutAxisTags(
  tags: AxisTagInput[],
  range: PriceRange,
  plotTop: number,
  plotHeight: number,
  tagHeight = 19,
): PlacedAxisTag[] {
  const minY = plotTop + tagHeight / 2 + 2;
  const maxY = plotTop + plotHeight - tagHeight / 2 - 2;

  const placed: PlacedAxisTag[] = tags.map((tag) => {
    const rawY = priceToY(tag.price, range, plotTop, plotHeight);
    let clipped: "top" | "bottom" | null = null;
    let y = rawY;
    if (rawY < minY) {
      y = minY;
      clipped = "top";
    } else if (rawY > maxY) {
      y = maxY;
      clipped = "bottom";
    }
    return { ...tag, rawY, y, clipped };
  });

  // Sort top-to-bottom; resolve collisions in two passes
  placed.sort((a, b) => a.y - b.y || b.priority - a.priority);
  const gap = tagHeight + 2;

  for (let i = 1; i < placed.length; i++) {
    const prev = placed[i - 1];
    const curr = placed[i];
    if (!prev || !curr) continue;
    if (curr.y - prev.y < gap) {
      curr.y = prev.y + gap;
    }
  }

  // If pushed past bottom, shift upward
  const last = placed[placed.length - 1];
  if (last && last.y > maxY) {
    last.y = maxY;
    for (let i = placed.length - 2; i >= 0; i--) {
      const next = placed[i + 1];
      const curr = placed[i];
      if (!next || !curr) continue;
      if (next.y - curr.y < gap) {
        curr.y = Math.max(minY, next.y - gap);
      }
    }
  }

  return placed;
}