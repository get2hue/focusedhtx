// Sketch: the 12 presets are found by their own textbook rules, on the chart's swing highs and lows (in percent terms).
// A preset is never matched by looks alone: every rule below is a gate, and the score says how clean a chart that passes is.
import type { Candle } from "./patterns";

export type Swing = { i: number; high: boolean; price: number };
type Bar = { high: number; low: number };
/** A chart's swing highs and lows: a turn counts once price has come back `size` from it. The last one is still forming. */
export function zigzag(candles: Bar[], size: number): Swing[] {
  const out: Swing[] = [];
  let dir = 0, hi = 0, lo = 0;
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i]!, H = candles[hi]!.high, L = candles[lo]!.low;
    if (dir >= 0 && c.high > H) { hi = i; if (dir === 0 && c.high - L >= size) { out.push({ i: lo, high: false, price: L }); dir = 1; } continue; }
    if (dir <= 0 && c.low < L) { lo = i; if (dir === 0 && H - c.low >= size) { out.push({ i: hi, high: true, price: H }); dir = -1; } continue; }
    if (dir === 1 && H - c.low >= size) { out.push({ i: hi, high: true, price: H }); dir = -1; lo = i; }
    else if (dir === -1 && c.high - L >= size) { out.push({ i: lo, high: false, price: L }); dir = 1; hi = i; }
  }
  if (dir === 1) out.push({ i: hi, high: true, price: candles[hi]!.high });
  if (dir === -1) out.push({ i: lo, high: false, price: candles[lo]!.low });
  return out;
}

export type Kind = "doubleTop" | "headShoulders" | "cup" | "flag" | "pennant" | "triangle" | "ascending" | "wedge";
/** A found pattern: its score, where it starts, its turns (candle, price) and the trendlines that frame it (candle, price at each end). */
export type RuleHit = { score: number; start: number; end: number; turns: [number, number][]; line: number[]; lines: [number, number, number, number][] };

export const RULES = {
  /** How many of the latest candles a pattern may span. */
  look: 200,
  /** Swing sizes tried, in typical candle ranges. */
  scales: [1.5, 2, 2.7, 3.6, 4.8, 6.5, 8.5, 11, 15, 20],
  /** A pattern lower than this many typical candle ranges is noise. */
  minHeight: 5,
  /** A chart that passes every rule scores at least this; the rest is how clean it is. */
  floor: 45,
} as const;

type Ctx = { hi: number[]; lo: number[]; cl: number[]; n: number; unit: number };
/** Pattern found in log prices: turns as [candle, value], an optional rounded stretch, and the framing lines. */
type Raw = { q: number; start: number; turns: [number, number][]; round?: [number, number]; lines: [number, number, number, number][] };

const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** 1 inside [a, b], falling to 0 at lo and hi. */
const band = (v: number, lo: number, a: number, b: number, hi: number) => (v < a ? clamp((v - lo) / (a - lo)) : v > b ? clamp((hi - v) / (hi - b)) : 1);
const mix = (parts: [number, number][]) => { let s = 0, w = 0; for (const [q, k] of parts) { s += q * k; w += k; } return s / w; };
const lowest = (c: Ctx, a: number, b: number) => { let at = Math.max(0, a); for (let i = at; i <= b; i++) if (c.lo[i]! < c.lo[at]!) at = i; return at; };
const highest = (c: Ctx, a: number, b: number) => { let at = Math.max(0, a); for (let i = at; i <= b; i++) if (c.hi[i]! > c.hi[at]!) at = i; return at; };
/** How closely the closes follow straight legs between the turns, as a share of the pattern's height. */
function legDrift(c: Ctx, turns: [number, number][], height: number): number {
  let dev = 0, count = 0;
  for (let k = 1; k < turns.length; k++) {
    const [i0, v0] = turns[k - 1]!, [i1, v1] = turns[k]!;
    for (let i = i0 + 1; i < i1; i++) { dev += Math.abs(c.cl[i]! - (v0 + (v1 - v0) * (i - i0) / (i1 - i0))); count++; }
  }
  return count ? dev / count / height : 0;
}
/** The candle of the first close beyond a level that moves with time, looking from `from` to the latest candle. */
const firstBelow = (c: Ctx, from: number, level: (i: number) => number) => { for (let i = from; i < c.n; i++) if (c.cl[i]! < level(i)) return i; return -1; };
const firstAbove = (c: Ctx, from: number, level: (i: number) => number) => { for (let i = from; i < c.n; i++) if (c.cl[i]! > level(i)) return i; return -1; };

/** The swings that make the pattern: a low still forming after its last high is the move away from it, not a turn. */
const endingHigh = (z: Swing[]) => (z.length && !z.at(-1)!.high ? z.slice(0, -1) : z);

/**
 * Double top: a run-up, two highs at the same price with a real dip between them, and price now falling to the dip's
 * low (the neckline) or just through it. Long since broken, or still sitting at the second high, is not a setup.
 */
function doubleTop(c: Ctx, z: Swing[]): Raw | null {
  const p = endingHigh(z);
  if (p.length < 3) return null;
  const h1 = p.at(-3)!, l1 = p.at(-2)!, h2 = p.at(-1)!, t = c.n - 1;
  if (!h1.high || l1.high || !h2.high) return null;
  const top = Math.max(h1.price, h2.price), h = (h1.price + h2.price) / 2 - l1.price, span = h2.i - h1.i, gap = Math.abs(h1.price - h2.price) / h;
  if (h < RULES.minHeight * c.unit || gap > .22 || span < 6 || t - h2.i < 1 || t - h2.i > span) return null;
  const mid = (l1.i - h1.i) / span;
  if (mid < .2 || mid > .8) return null;
  // The run-up: price came from well below the neckline, and nothing in it stands above the two tops.
  const from = Math.max(0, h1.i - Math.round(span * 1.5)), base = lowest(c, from, h1.i - 1), lead = (h1.price - c.lo[base]!) / h;
  if (h1.i - base < 3 || lead < 1.6 || c.hi[highest(c, from, h1.i - 1)]! > top) return null;
  const C = c.cl[t]!, past = (l1.price - C) / h, broke = firstBelow(c, h2.i + 1, () => l1.price);
  if (past < -.45 || past > .55 || c.lo[lowest(c, h2.i, t)]! < l1.price - .8 * h) return null;
  if (broke >= 0 && t - broke > Math.max(2, Math.round(span * .2))) return null;
  const turns: [number, number][] = [[base, c.lo[base]!], [h1.i, h1.price], [l1.i, l1.price], [h2.i, h2.price], [t, C]];
  const q = mix([[1 - gap / .22, .3], [1 - Math.abs(mid - .5) / .3, .12], [clamp((lead - 1.6) / 1.4), .13], [band(past, -.45, -.12, .3, .55), .25], [1 - legDrift(c, turns, h) / .3, .2]]);
  return { q, start: base, turns, lines: [[h1.i, l1.price, t, l1.price]] };
}

/**
 * Head and shoulders: a run-up, three highs with the middle one clearly the highest and the outer two about level,
 * the two dips between them about level (the neckline), and price now falling to the neckline or just through it.
 */
function headShoulders(c: Ctx, z: Swing[]): Raw | null {
  const p = endingHigh(z);
  if (p.length < 5) return null;
  const [ls, t1, hd, t2, rs] = p.slice(-5) as [Swing, Swing, Swing, Swing, Swing], t = c.n - 1;
  if (!ls.high || !hd.high || !rs.high) return null;
  const neck = (i: number) => t1.price + (t2.price - t1.price) * (i - t1.i) / (t2.i - t1.i);
  const H = hd.price - neck(hd.i), sl = (ls.price - neck(ls.i)) / H, sr = (rs.price - neck(rs.i)) / H, tilt = Math.abs(t1.price - t2.price) / H;
  const a = hd.i - ls.i, b = rs.i - hd.i, width = a + b;
  if (H < RULES.minHeight * 1.2 * c.unit || Math.min(sl, sr) < .25 || Math.max(sl, sr) > .8 || Math.abs(sl - sr) > .35 || tilt > .2) return null;
  if (Math.min(a, b) < 3 || a / b < .4 || a / b > 2.5 || t - rs.i < 1 || t - rs.i > width * .6) return null;
  const from = Math.max(0, ls.i - Math.round(width * .75)), base = lowest(c, from, ls.i - 1);
  if (ls.i - base < 2 || c.lo[base]! > t1.price - .1 * H || c.hi[highest(c, from, ls.i - 1)]! > hd.price) return null;
  const C = c.cl[t]!, past = (neck(t) - C) / H, broke = firstBelow(c, rs.i + 1, neck);
  if (past < -.5 * sr || past > .5) return null;
  if (broke >= 0 && t - broke > Math.max(2, Math.round(width * .15))) return null;
  const turns: [number, number][] = [[base, c.lo[base]!], [ls.i, ls.price], [t1.i, t1.price], [hd.i, hd.price], [t2.i, t2.price], [rs.i, rs.price], [t, C]];
  const q = mix([[1 - Math.abs(sl - sr) / .35, .25], [1 - tilt / .2, .15], [1 - Math.abs(Math.log(a / b)) / Math.log(2.5), .12], [clamp((1 - Math.max(sl, sr)) / .4), .1], [band(past, -.5 * sr, -.12, .25, .5), .2], [1 - legDrift(c, turns, H) / .3, .18]]);
  return { q, start: base, turns, lines: [[ls.i, neck(ls.i), t, neck(t)]] };
}

/**
 * Cup and handle: two rims at about the same price with a rounded, not V-shaped, base between them, then a small
 * pullback from the right rim (the handle) that stays in the upper half of the cup, with price still at the rim.
 */
function cup(c: Ctx, z: Swing[]): Raw | null {
  const p = endingHigh(z);
  if (p.length < 3) return null;
  const r1 = p.at(-3)!, b = p.at(-2)!, r2 = p.at(-1)!, t = c.n - 1;
  if (!r1.high || !r2.high) return null;
  const D = r2.price - b.price, left = (r1.price - b.price) / D, w = r2.i - r1.i, handle = t - r2.i;
  if (D < RULES.minHeight * 1.2 * c.unit || w < 10 || left < .6 || left > 1.25 || handle < 2 || handle > w * .5) return null;
  const mid = (b.i - r1.i) / w;
  if (mid < .25 || mid > .75) return null;
  // Rounded: the base spends its time low. A V spends 40% of it in the lower 40%; a bowl about 60%.
  const floor = b.price + .4 * Math.min(1, left) * D;
  let low = 0;
  for (let i = r1.i + 1; i < r2.i; i++) if (c.cl[i]! < floor) low++;
  const round = low / (w - 1);
  if (round < .46) return null;
  const dipAt = lowest(c, r2.i + 1, t), dip = (r2.price - c.lo[dipAt]!) / D, C = c.cl[t]!, under = (r2.price - C) / D, out = firstAbove(c, r2.i + 1, () => r2.price);
  if (dip < .06 || dip > .5 || under > .4 || under < -.12) return null;
  if (out >= 0 && t - out > 2) return null;
  const turns: [number, number][] = [[r1.i, r1.price], [b.i, b.price], [r2.i, r2.price]];
  if (dipAt < t) turns.push([dipAt, c.lo[dipAt]!]);
  turns.push([t, C]);
  const q = mix([[band(left, .6, .75, 1.08, 1.25), .22], [clamp((round - .46) / .16), .28], [1 - Math.abs(mid - .5) / .25, .12], [band(dip, .06, .1, .33, .5), .2], [band(under, -.12, -.05, .2, .4), .18]]);
  return { q, start: r1.i, turns, round: [0, 2], lines: [[r2.i, r2.price, t, r2.price]] };
}

/** The least-squares line through swing points, as price at a candle. */
function lineOf(points: Swing[]): (i: number) => number {
  const n = points.length, mx = points.reduce((s, p) => s + p.i, 0) / n, my = points.reduce((s, p) => s + p.price, 0) / n;
  let num = 0, den = 0;
  for (const p of points) { num += (p.i - mx) * (p.price - my); den += (p.i - mx) ** 2; }
  const k = den ? num / den : 0;
  return (i) => my + k * (i - mx);
}

/**
 * The continuation patterns: a sharp move up (the pole), then a pause held between two trendlines drawn through its
 * swing highs and its swing lows, with price still inside them or just breaking out. Which pattern it is depends on
 * the two lines: a flag's run down in parallel, a pennant's and a triangle's close in from both sides, an ascending
 * triangle's top is flat over rising lows, a wedge's both run down and close in.
 */
function pause(kind: Kind, c: Ctx, z: Swing[]): Raw | null {
  const t = c.n - 1;
  let best: Raw | null = null;
  for (let j = z.length - 4; j >= 1 && j >= z.length - 10; j--) {
    const p1 = z[j]!, p0 = z[j - 1]!;
    if (!p1.high) continue;
    const pole = p1.price - p0.price, poleLen = p1.i - p0.i, len = t - p1.i, swings = z.slice(j), highs = swings.filter((s) => s.high), lows = swings.filter((s) => !s.high);
    if (pole < RULES.minHeight * 1.6 * c.unit || poleLen < 2 || len < 6 || len > poleLen * 5 || highs.length < 2 || lows.length < 2) continue;
    const up = lineOf(highs), dn = lineOf(lows), w0 = up(p1.i) - dn(p1.i), w1 = up(t) - dn(t);
    if (w0 <= 0 || w1 < 0) continue;
    const size = w0 / pole, r = w1 / w0, du = (up(t) - up(p1.i)) / w0, dl = (dn(t) - dn(p1.i)) / w0;
    // The pole is the move that matters: the pause gives back part of it only, and never stands far above it.
    const floor = Math.min(...lows.map((s) => s.price)), roof = Math.max(...highs.map((s) => s.price));
    if ((floor - p0.price) / pole < .3 || (roof - p1.price) / pole > .12 || size > .85) continue;
    // Every swing sits on its line, and the candles stay between the two.
    const miss = Math.max(...highs.map((s) => Math.abs(s.price - up(s.i))), ...lows.map((s) => Math.abs(s.price - dn(s.i)))) / w0;
    if (miss > .22) continue;
    let outside = 0;
    for (let i = p1.i + 1; i < t; i++) if (c.cl[i]! > up(i) + .12 * w0 || c.cl[i]! < dn(i) - .12 * w0) outside++;
    const C = c.cl[t]!, over = (C - up(t)) / w0;
    if (outside / len > .06 || C < dn(t) - .1 * w0 || over > .6) continue;
    // A triangle or wedge takes time to form; a tiny pause at the end of a long trend is not one. Its highs and lows step one way only.
    const rising = (s: Swing[]) => s.every((x, k) => !k || x.price > s[k - 1]!.price), falling = (s: Swing[]) => s.every((x, k) => !k || x.price < s[k - 1]!.price);
    if (kind !== "flag" && kind !== "pennant" && len < poleLen * .6) continue;
    let shape = 0;
    if (kind === "flag") { if (r < .55 || r > 1.5 || du > -.25 || dl > -.25 || size > .5 || (floor - p0.price) / pole < .45 || len > poleLen * 3) continue; shape = mix([[1 - Math.abs(r - 1) / .5, .6], [clamp((.5 - size) / .25), .4]]); }
    else if (kind === "pennant") { if (r > .6 || du > -.1 || dl < .1 || size > .45 || len > poleLen * 3) continue; shape = mix([[clamp((.6 - r) / .35), .5], [clamp((.45 - size) / .2), .5]]); }
    else if (kind === "triangle") { if (r > .6 || du > -.15 || dl < .15 || size < .35 || highs.length + lows.length < 5 || !falling(highs) || !rising(lows)) continue; shape = mix([[clamp((.6 - r) / .35), .6], [1 - Math.abs(du + dl) / Math.max(-du, dl), .4]]); }
    else if (kind === "ascending") {
      const level = highs.reduce((s, x) => s + x.price, 0) / highs.length, flat = Math.max(...highs.map((s) => Math.abs(s.price - level))) / w0;
      if (Math.abs(du) > .1 || flat > .06 || dl < .3 || r > .75 || highs.length + lows.length < 5 || !rising(lows)) continue;
      shape = mix([[1 - flat / .06, .6], [clamp((.75 - r) / .45), .4]]);
    } else if (kind === "wedge") { if (r > .7 || du > -.3 || dl > -.1 || highs.length + lows.length < 5 || !falling(highs) || !falling(lows)) continue; shape = mix([[clamp((.7 - r) / .4), .6], [clamp(-dl / .5), .4]]); }
    else continue;
    const q = mix([[1 - miss / .22, .3], [shape, .3], [clamp((highs.length + lows.length - 4) / 2), .15], [clamp((1 / size - 1.2) / 1.5), .1], [1 - (outside / len) / .06, .05], [band(over, -1.2, -.6, .25, .6), .1]]);
    if (best && best.q >= q) continue;
    const turns: [number, number][] = [[p0.i, p0.price], ...swings.filter((s) => s.i < t).map((s): [number, number] => [s.i, s.price]), [t, C]];
    best = { q, start: p0.i, turns, lines: [[p1.i, up(p1.i), t, up(t)], [lows[0]!.i, dn(lows[0]!.i), t, dn(t)]] };
  }
  return best;
}

/** Looks for one pattern on the latest candles. `flip` searches for its mirror image (a double bottom for a double top). */
export function detect(kind: Kind, candles: Candle[], flip = false): RuleHit | null {
  const base = Math.max(0, candles.length - RULES.look), n = candles.length - base;
  if (n < 20) return null;
  const s = flip ? -1 : 1, hi: number[] = [], lo: number[] = [], cl: number[] = [];
  for (let i = base; i < candles.length; i++) { const k = candles[i]!, h = Math.log(k.high), l = Math.log(k.low); hi.push(flip ? -l : h); lo.push(flip ? -h : l); cl.push(s * Math.log(k.close)); }
  const ranges = hi.map((h, i) => h - lo[i]!).sort((a, b) => a - b), unit = ranges[n >> 1]! || 1e-4, c: Ctx = { hi, lo, cl, n, unit };
  const bars = hi.map((high, i) => ({ high, low: lo[i]! }));
  let best: Raw | null = null;
  for (const scale of RULES.scales) {
    const z = zigzag(bars, scale * unit);
    const hit = kind === "doubleTop" ? doubleTop(c, z) : kind === "headShoulders" ? headShoulders(c, z) : kind === "cup" ? cup(c, z) : pause(kind, c, z);
    if (hit && (!best || hit.q > best.q)) best = hit;
  }
  if (!best) return null;
  const price = (v: number) => Math.exp(s * v), { turns, round } = best, line: number[] = [];
  for (let k = 1; k < turns.length; k++) {
    const [i0, v0] = turns[k - 1]!, [i1, v1] = turns[k]!, bowl = round && k - 1 >= round[0] && k - 1 < round[1];
    for (let i = k === 1 ? i0 : i0 + 1; i <= i1; i++) {
      const u = i1 === i0 ? 1 : (i - i0) / (i1 - i0);
      // A cup is drawn as a bowl: steep off the rim, flat across the base.
      const f = !bowl ? u : v1 < v0 ? Math.sin(Math.PI / 2 * u) : 1 - Math.sin(Math.PI / 2 * (1 - u));
      line.push(price(v0 + (v1 - v0) * f));
    }
  }
  return {
    score: RULES.floor + (100 - RULES.floor) * clamp(best.q), start: base + best.start, end: candles.length - 1,
    turns: turns.map(([i, v]): [number, number] => [base + i, price(v)]), line,
    lines: best.lines.map(([i0, v0, i1, v1]): [number, number, number, number] => [base + i0, price(v0), base + i1, price(v1)]),
  };
}
