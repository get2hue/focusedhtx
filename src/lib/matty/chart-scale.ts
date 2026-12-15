// Display only: how a setup's chart fits its price scale and stacks its price tags. Never a signal.

export const CHART = {
  /** A price line this far past the candles (share of their height) still widens the scale; farther ones are pinned to the edge as a tag. */
  reach: 0.35,
  /** Empty room above and below, share of the scale. */
  pad: 0.06,
  /** Smallest distance between two price tags, px. */
  labelGap: 14,
};

export type Mark = { key: string; p: number };
export type Frame = { lo: number; hi: number; off: Record<string, "above" | "below"> };

/**
 * The price scale: the candles decide it. A far-away target, stop or level never flattens them;
 * it is reported in `off` so the chart can pin it to the top or bottom edge instead.
 */
export function chartFrame(bars: readonly { h: number; l: number }[], marks: readonly Mark[], reach = CHART.reach, pad = CHART.pad): Frame {
  let lo = Infinity, hi = -Infinity;
  for (const b of bars) { if (b.l < lo) lo = b.l; if (b.h > hi) hi = b.h; }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: 0, hi: 1, off: {} };
  const span = hi - lo || Math.abs(hi) * 0.01 || 1;
  const top = hi + reach * span, bottom = lo - reach * span;
  const off: Frame["off"] = {};
  let fLo = lo, fHi = hi;
  for (const m of marks) {
    if (!Number.isFinite(m.p)) continue;
    if (m.p > top) off[m.key] = "above";
    else if (m.p < bottom) off[m.key] = "below";
    else { fLo = Math.min(fLo, m.p); fHi = Math.max(fHi, m.p); }
  }
  const room = (fHi - fLo || span) * pad;
  return { lo: fLo - room, hi: fHi + room, off };
}

/** Moves tags apart so none overlap and all stay between `min` and `max`; returned in the order given. */
export function spreadLabels(ys: readonly number[], gap: number, min: number, max: number): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => (ys[a] ?? 0) - (ys[b] ?? 0));
  const out = ys.map((y) => Math.min(max, Math.max(min, y)));
  for (let k = 1; k < order.length; k++) {
    const i = order[k]!, prev = order[k - 1]!;
    if (out[i]! - out[prev]! < gap) out[i] = out[prev]! + gap;
  }
  const last = order[order.length - 1];
  if (last != null && out[last]! > max) {
    out[last] = max;
    for (let k = order.length - 2; k >= 0; k--) {
      const i = order[k]!, next = order[k + 1]!;
      if (out[next]! - out[i]! < gap) out[i] = out[next]! - gap;
    }
  }
  return out;
}
