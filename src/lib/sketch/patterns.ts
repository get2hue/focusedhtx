// Sketch: the 12 preset shapes and the one finder (`findPattern`) that drives scans, overlays and past results.
// A preset is found by its own rules (rules.ts); a hand drawing by pairing its turns with the chart's swings (`findFit`).
import { detect, zigzag, RULES, type Kind, type Swing } from "./rules";
export { zigzag, type Swing };
export type Point = { x: number; y: number };
export type Timeframe = "4H" | "Daily" | "Weekly" | "Monthly";
export type Candle = { time: number; open: number; high: number; low: number; close: number };
// Each preset keeps the look of the user's reference sheet (the price line, the trendlines that frame it, the breakout
// arrow) with proportions measured on real history: the 200 closest real stretches per pattern across the 311 tickers
// on 4H, Daily, Weekly and Monthly showed fewer and shallower swings than the sheet draws. Positions are x, price (up).
type Trace = { name: string; line: number[][]; lines?: number[][][]; tip: number[] };
const cup = Array.from({ length: 29 }, (_, i) => { const t = i / 28; return [70 * t, (t <= .5 ? 70 : 100) * (1 - Math.sin(Math.PI * t))]; });
const shoulders: Trace = { name: "Head and Shoulders", line: [[0,10],[14,48],[27,22],[45,100],[63,22],[76,46],[100,5]], tip: [108,-12] };
const flag: Trace = { name: "Flag", line: [[0,0],[38,100],[48,78],[58,90],[68,68],[78,80],[88,58],[97,72]], lines: [[[34,102],[100,69]],[[44,80],[94,55]]], tip: [106,104] };
/** The same pattern upside down, around the middle of its price line. */
const mirror = (t: Trace, name: string): Trace => {
  const ys = t.line.map((p) => p[1]!), sum = Math.min(...ys) + Math.max(...ys), f = (p: number[]) => [p[0]!, sum - p[1]!];
  return { name, line: t.line.map(f), tip: f(t.tip), ...(t.lines ? { lines: t.lines.map((l) => l.map(f)) } : {}) };
};
const traces: Trace[] = [
  shoulders,
  { name: "Cup and Handle", line: [...cup, [100,78]], lines: [[[68,106],[102,84]],[[68,94],[102,72]]], tip: [110,106] },
  { name: "Double Top", line: [[0,0],[30,100],[50,68],[70,100],[100,20]], tip: [108,2] },
  { name: "Double Bottom", line: [[0,100],[30,0],[50,32],[70,0],[100,80]], tip: [108,98] },
  { name: "Triangle", line: [[0,0],[28,100],[44,45],[62,86],[76,58],[92,74]], lines: [[[24,101.6],[100,70.5]],[[40,43.4],[100,67.8]]], tip: [100,96] },
  flag,
  { name: "Wedge", line: [[0,100],[24,0],[38,36],[48,16],[62,46],[72,30],[86,54],[95,42]], lines: [[[30,33],[100,60]],[[20,-2.6],[100,48.6]]], tip: [103,22] },
  { name: "Pennant", line: [[0,0],[24,100],[36,62],[48,90],[58,70],[68,84],[76,75],[84,79]], lines: [[[20,101.5],[96,73.3]],[[32,60.7],[96,81.8]]], tip: [92,100] },
  { name: "Ascending Triangle", line: [[0,0],[24,90],[38,45],[52,90],[64,60],[76,90],[86,72],[96,91]], lines: [[[20,90],[100,90]],[[34,42.7],[92,75.8]]], tip: [104,110] },
  { name: "Descending Triangle", line: [[0,100],[22,10],[36,52],[50,10],[62,40],[74,10],[84,28],[95,9]], lines: [[[32,54],[92,24]],[[18,10],[100,10]]], tip: [103,-10] },
  mirror(shoulders, "Inverse Head and Shoulders"),
  mirror(flag, "Bear Flag"),
];
export type Preset = { name: string; points: Point[]; lines: [Point, Point][]; arrow: [Point, Point]; breakout: "up" | "down" };
/** Fits a trace and its marks into the 0–1 drawing box, up being a higher price. */
function build(t: Trace): Preset {
  const all = [...t.line, ...(t.lines ?? []).flat(), t.tip], xs = all.map((p) => p[0]!), ys = all.map((p) => p[1]!);
  const x0 = Math.min(...xs), w = Math.max(...xs) - x0, y0 = Math.min(...ys), h = Math.max(...ys) - y0;
  const at = (p: number[]): Point => ({ x: (p[0]! - x0) / w, y: (p[1]! - y0) / h });
  const end = t.line.at(-1)!;
  return { name: t.name, points: t.line.map(at), lines: (t.lines ?? []).map((l) => [at(l[0]!), at(l[1]!)]), arrow: [at(end), at(t.tip)], breakout: t.tip[1]! > end[1]! ? "up" : "down" };
}
export const presets: Preset[] = traces.map(build);
export function normalize(values: number[]) { const min = Math.min(...values), span = Math.max(...values) - min; return values.map((v) => (span ? (v - min) / span : .5)); }
export function resample(points: Point[], length: number): number[] {
  const p = [...points].sort((a, b) => a.x - b.x);
  if (!p.length) return [];
  const start = p[0]!.x, span = p.at(-1)!.x - start;
  let cursor = 0;
  return Array.from({ length }, (_, i) => {
    const x = start + span * i / (length - 1);
    while (cursor < p.length - 2 && p[cursor + 1]!.x < x) cursor++;
    const a = p[cursor]!, b = p[Math.min(cursor + 1, p.length - 1)]!;
    return b.x === a.x ? a.y : a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
  });
}
export function similarity(a: number[], b: number[]): number {
  if (a.length !== b.length || !a.length) return 0;
  const x = normalize(a), y = normalize(b), n = x.length, mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let error = 0, cov = 0, vx = 0, vy = 0;
  x.forEach((v, i) => { const w = y[i]!; error += Math.abs(v - w); cov += (v - mx) * (w - my); vx += (v - mx) ** 2; vy += (w - my) ** 2; });
  const corr = vx && vy ? cov / Math.sqrt(vx * vy) : vx === vy ? 1 : 0;
  return Math.max(0, Math.min(100, 100 * (.55 * (1 - error / n) + .45 * (corr + 1) / 2)));
}
/** How well the candles themselves trace the shape: the run of their highs and the run of their lows must both follow it. */
export function candleFit(target: number[], candles: Candle[]): number {
  if (target.length !== candles.length || !target.length) return 0;
  return (similarity(target, candles.map((c) => c.high)) + similarity(target, candles.map((c) => c.low))) / 2;
}
/** Where the shape turns: the first point, every swing high and low worth a tenth of its height, and the last point. */
export function pivots(target: number[]): number[] {
  const t = normalize(target), out = [0];
  let ext = 0, dir = 0;
  for (let i = 1; i < t.length; i++) {
    const move = t[i]! - t[ext]!;
    if (dir === 0) { if (Math.abs(move) >= PIVOT_MOVE) { dir = Math.sign(move); ext = i; } }
    else if (move * dir > 0) ext = i;
    else if (-move * dir >= PIVOT_MOVE) { out.push(ext); dir = -dir; ext = i; }
  }
  if (out.at(-1) !== t.length - 1) out.push(t.length - 1);
  return out;
}
const PIVOT_MOVE = .1;
/**
 * How well the chart makes the shape's swings. Each swing high is the highest candle high, and each swing low the
 * lowest candle low, between the turns either side of it; the chart must turn about where the shape turns (timing),
 * at about the same height (level), and every leg must go the same way about as far (agree). A chart that lacks a
 * swing is not the pattern, however alike it looks: a leg going the wrong way or far too small, a turn made at the
 * wrong time, or a latest price far from where the shape ends each halve the result, which keeps it off the list.
 */
export function legFit(target: number[], candles: Candle[]): number {
  const n = target.length;
  if (n !== candles.length || n < 2) return 0;
  const lo = Math.min(...candles.map((c) => c.low)), span = Math.max(...candles.map((c) => c.high)) - lo;
  if (!span) return similarity(target, candles.map((c) => c.close));
  const t = normalize(target), at = pivots(target), last = at.length - 1, reach = Math.max(1, Math.round(n * .05));
  let late = 0, broken = false;
  const seen = at.map((i, k) => {
    if (k === last) return (candles[i]!.close - lo) / span; // the latest price is where the shape ends
    const high = k === 0 ? t[at[1]!]! < t[i]! : t[i]! > t[at[k - 1]!]!;
    const from = k ? at[k - 1]! + 1 : 0, to = k ? at[k + 1]! - 1 : Math.min(reach, at[1]! - 1);
    let v = high ? -Infinity : Infinity, where = i;
    for (let j = from; j <= to; j++) { const c = high ? candles[j]!.high : candles[j]!.low; if (high ? c > v : c < v) { v = c; where = j; } }
    if (k) { const miss = Math.min(1, Math.max(0, Math.abs(where - i) - 1) / Math.max(1, (at[k + 1]! - at[k - 1]!) / 2)); late += miss; if (miss >= TURN_MISS) broken = true; }
    return (v - lo) / span;
  });
  let weight = 0, agree = 0, off = 0;
  for (let k = 0; k <= last; k++) {
    off += Math.abs(seen[k]! - t[at[k]!]!);
    if (!k) continue;
    const want = t[at[k]!]! - t[at[k - 1]!]!, got = seen[k]! - seen[k - 1]!, w = Math.abs(want);
    weight += w;
    const share = want * got > 0 ? Math.min(Math.abs(got), w) / Math.max(Math.abs(got), w) : 0;
    agree += w * share;
    if (share < LEG_MIN) broken = true;
  }
  if (!weight) return similarity(target, candles.map((c) => c.close));
  const level = Math.max(0, 1 - off / (last + 1) / LEVEL_MISS), timing = last > 1 ? 1 - late / (last - 1) : 1;
  let score = 100 * (.4 * agree / weight + .35 * level + .25 * timing);
  if (broken || Math.abs(seen[last]! - t[at[last]!]!) > END_MISS) score /= 2;
  return score;
}
/** Average distance, as a share of the chart's height, between where the chart turns and where the shape turns that leaves no credit for level. */
const LEVEL_MISS = .4;
/** A leg smaller than this share of the shape's leg (or larger than its inverse), or going the other way, is a missing swing. */
const LEG_MIN = .4;
/** A turn made this far from the shape's turn, as a share of the room between its neighbours, is a missing swing. */
const TURN_MISS = .75;
/** How far the latest price may sit from the shape's last point, as a share of the chart's height. */
const END_MISS = .3;
/** The score every scan, card and past result uses: the closing line and the candles must look like the shape, and the chart must make each of its swings. */
export function matchScore(target: number[], candles: Candle[]): number {
  // A chart that merely drifts the same way scores about 60 on looks alone, so looks only count above that.
  const look = Math.max(0, ((similarity(target, candles.map((c) => c.close)) + candleFit(target, candles)) / 2 - LOOK_FLOOR) / (100 - LOOK_FLOOR)) * 100;
  return W_LOOK * look + (1 - W_LOOK) * legFit(target, candles);
}
const W_LOOK = .4, LOOK_FLOOR = 40;
/** Real patterns take a little more or less time than the chosen length: the latest stretch is tried at three lengths and the best one kept. */
export function bestWindow(points: Point[], candles: Candle[], length: number): { score: number; candles: Candle[] } | null {
  let best: { score: number; candles: Candle[] } | null = null;
  for (const n of new Set(STRETCH.map((f) => Math.round(length * f)))) {
    if (candles.length < n) continue;
    const recent = candles.slice(-n), score = matchScore(resample(points, n), recent);
    if (!best || score > best.score) best = { score, candles: recent };
  }
  return best;
}
const STRETCH = [1, .75, 1.25];
export function resample4H(candles: Candle[]): Candle[] {
  const groups = new Map<string, Candle>();
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  for (const c of candles) {
    const parts = fmt.formatToParts(new Date(c.time * 1000));
    const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";
    const mins = Number(part("hour")) * 60 + Number(part("minute"));
    const key = `${part("year")}-${part("month")}-${part("day")}-${Math.floor((mins - 570) / 240)}`, g = groups.get(key);
    groups.set(key, g ? { time: c.time, open: g.open, high: Math.max(g.high, c.high), low: Math.min(g.low, c.low), close: c.close } : c);
  }
  return [...groups.values()];
}

// ---- Finding a pattern on a chart: the chart's own swings, one for each turn of the shape ----
/** A shape reduced to its turns (time and height, 0–1), with the full line kept for the stretches between them. */
export type Shape = { xs: number[]; ys: number[]; curve: number[] };
const CURVE = 201;
export function shapeOf(points: Point[]): Shape {
  const curve = normalize(resample(points, CURVE)), at = pivots(curve);
  return { xs: at.map((i) => i / (CURVE - 1)), ys: at.map((i) => curve[i]!), curve };
}
const curveAt = (s: Shape, x: number) => { const p = Math.max(0, Math.min(1, x)) * (CURVE - 1), i = Math.min(CURVE - 2, Math.floor(p)); return s.curve[i]! + (s.curve[i + 1]! - s.curve[i]!) * (p - i); };
/** Where a pattern sits on a chart: the candles it covers, the candle of each turn, and the pattern's own price at every candle. */
export type Fit = { score: number; start: number; end: number; turns: number[]; line: number[]; /** Trendlines that frame a preset: candle and price at each end. */ lines?: [number, number, number, number][] };
export const FIT = {
  /** How many of the latest candles a pattern may span, and the fewest it needs. */
  look: 160, minLen: 16, perLeg: 3,
  /** Swing sizes tried, in typical candle ranges: the same chart is read at small and large swings. */
  scales: [1, 1.3, 1.7, 2.2, 2.9, 3.8, 5, 6.5, 8.5, 11, 14],
  /** A pattern lower than this many typical candle ranges is noise. */
  minHeight: 5,
  /** Average miss (share of the pattern's height / length) that leaves no credit, and the single miss that rules a chart out. */
  levelMiss: .32, levelMax: .22, timeMiss: .4, timeMax: .25, pathMiss: .4,
  wLevel: .45, wTime: .2, wPath: .35,
} as const;
/**
 * Finds the shape on the latest candles. The chart is read as swings (at several swing sizes); its latest swings are
 * paired one for one with the shape's turns, the latest price being where the shape ends. The shape is then laid on
 * those prices (least squares, in percent terms) and the chart is judged on three things: each turn at the shape's
 * height (level), about when the shape turns (timing), and the candles between turns following the shape's line (path).
 * A swing the shape does not have, or one it has and the chart lacks, changes the count of turns: no pairing, no match.
 */
export function findFit(shape: Shape, candles: Candle[]): Fit | null {
  const k = shape.xs.length - 1;
  if (k < 2) return null;
  const base = Math.max(0, candles.length - FIT.look), n = candles.length - base;
  if (n < FIT.minLen) return null;
  const L = candles.slice(base).map((c) => ({ time: c.time, open: Math.log(c.open), high: Math.log(c.high), low: Math.log(c.low), close: Math.log(c.close) }));
  const ranges = L.map((c) => c.high - c.low).sort((a, b) => a - b), unit = ranges[ranges.length >> 1]! || 1e-4, end = n - 1;
  let best: Fit | null = null;
  for (const scale of FIT.scales) {
    const z = zigzag(L, scale * unit);
    for (const drop of [0, 1]) {
      // The swing still forming is either the shape's last turn, or part of its last leg.
      const piv = drop ? z.slice(0, -1) : z;
      if (piv.length < k || (!drop && piv.at(-1)!.i === end)) continue;
      const q = piv.slice(-k);
      if (q[k - 1]!.high !== shape.ys[k - 1]! > shape.ys[k - 2]!) continue;
      const idx = [...q.map((p) => p.i), end], val = [...q.map((p) => p.price), L[end]!.close];
      let sy = 0, sv = 0, syy = 0, syv = 0;
      for (let j = 1; j <= k; j++) { const y = shape.ys[j]!, v = val[j]!; sy += y; sv += v; syy += y * y; syv += y * v; }
      const den = k * syy - sy * sy;
      if (den <= 0) continue;
      const a = (k * syv - sy * sv) / den, b = (sv - a * sy) / k;
      if (a < FIT.minHeight * unit) continue;
      // The lead-in: a longer run into the pattern is cut where it passes the shape's first point.
      const want0 = a * shape.ys[0]! + b, up = q[1]!.high;
      let start = idx[0]!, miss0 = (val[0]! - want0) / a;
      for (let i = idx[1]! - 1; i >= idx[0]!; i--) if (up ? L[i]!.low <= want0 : L[i]!.high >= want0) { start = i; miss0 = 0; break; }
      const len = end - start;
      if (len + 1 < Math.max(FIT.minLen, FIT.perLeg * k)) continue;
      idx[0] = start;
      let off = Math.abs(miss0), worst = off, late = 0, bad = false;
      for (let j = 1; j <= k; j++) { const e = Math.abs(val[j]! - (a * shape.ys[j]! + b)) / a; off += e; worst = Math.max(worst, e); }
      for (let j = 1; j < k; j++) { const d = Math.abs((idx[j]! - start) / len - shape.xs[j]!); late += d; if (d > FIT.timeMax) bad = true; }
      if (bad || worst > FIT.levelMax) continue;
      const line: number[] = [];
      let dev = 0, j = 0;
      for (let i = start; i <= end; i++) {
        while (j < k - 1 && i > idx[j + 1]!) j++;
        const span = idx[j + 1]! - idx[j]!, x = shape.xs[j]! + (span ? (i - idx[j]!) / span : 1) * (shape.xs[j + 1]! - shape.xs[j]!), want = a * curveAt(shape, x) + b;
        line.push(Math.exp(want)); dev += Math.abs(L[i]!.close - want) / a;
      }
      const level = Math.max(0, 1 - off / (k + 1) / FIT.levelMiss), timing = k > 1 ? Math.max(0, 1 - late / (k - 1) / FIT.timeMiss) : 1, path = Math.max(0, 1 - dev / (len + 1) / FIT.pathMiss);
      const score = 100 * (FIT.wLevel * level + FIT.wTime * timing + FIT.wPath * path);
      if (!best || score > best.score) best = { score, start: base + start, end: base + end, turns: idx.map((i) => base + i), line };
    }
  }
  return best;
}

/** Which textbook pattern each preset is, and whether it is the mirror image of the one the rules describe. */
const PRESET_RULE: Record<string, [Kind, boolean]> = {
  "Head and Shoulders": ["headShoulders", false], "Inverse Head and Shoulders": ["headShoulders", true], "Double Top": ["doubleTop", false], "Double Bottom": ["doubleTop", true],
  "Cup and Handle": ["cup", false], Triangle: ["triangle", false], Pennant: ["pennant", false], Flag: ["flag", false], "Bear Flag": ["flag", true],
  "Ascending Triangle": ["ascending", false], "Descending Triangle": ["ascending", true], Wedge: ["wedge", true],
};
/** The rules for a drawing that is one of the presets, untouched; an edited or hand-drawn shape has none. */
export function ruleOf(points: Point[]): [Kind, boolean] | null {
  const same = presets.find((p) => p.points.length === points.length && p.points.every((q, i) => Math.abs(q.x - points[i]!.x) < 1e-6 && Math.abs(q.y - points[i]!.y) < 1e-6));
  return same ? PRESET_RULE[same.name] ?? null : null;
}
/** A fixed length for a drawing with a single leg, which has no turns to pair with a chart's swings. */
const ONE_LEG = 40;
/** The one finder every scan, card overlay and past result uses: swings paired with turns, or the closing-line comparison for a one-leg drawing. */
export function findPattern(points: Point[], candles: Candle[]): Fit | null {
  const rule = ruleOf(points);
  if (rule) { const hit = detect(rule[0], candles, rule[1]); return hit && { score: hit.score, start: hit.start, end: hit.end, turns: hit.turns.map((p) => p[0]), line: hit.line, lines: hit.lines }; }
  const shape = shapeOf(points);
  if (shape.xs.length >= 3) return findFit(shape, candles);
  const w = bestWindow(points, candles, ONE_LEG);
  if (!w) return null;
  const n = w.candles.length, start = candles.length - n, closes = w.candles.map((c) => c.close), lo = Math.min(...closes), span = Math.max(...closes) - lo;
  return { score: w.score, start, end: candles.length - 1, turns: [start, candles.length - 1], line: normalize(resample(points, n)).map((v) => lo + v * span) };
}
/** A match as a card draws it: the pattern's candles with a little of the chart before them, and the pattern's own price line. */
export type Window = { candles: Candle[]; pad: number; turns: number[]; line: number[]; lines: [number, number, number, number][] };
export function windowOf(candles: Candle[], fit: Fit, after = 0): Window {
  const pad = Math.min(fit.start, Math.round((fit.end - fit.start) * LEAD));
  return { candles: candles.slice(fit.start - pad, fit.end + 1 + after), pad, turns: fit.turns.map((i) => i - fit.start + pad), line: fit.line, lines: (fit.lines ?? []).map(([a, p, b, q]) => [a - fit.start + pad, p, b - fit.start + pad, q]) };
}
const LEAD = .25;
export type Occurrence = { start: number; end: number; score: number; returns: (number | null)[]; fit: Fit };
/** The earlier times the same chart made the pattern (found the same way, candle by candle, ending before `before`), and what price did 5, 10 and 20 candles later. */
export function historyStats(candles: Candle[], points: Point[], before = candles.length - 1, min = 80) {
  const found: Occurrence[] = [];
  for (let end = FIT.minLen; end < before; end++) {
    const from = Math.max(0, end + 1 - RULES.look), fit = findPattern(points, candles.slice(from, end + 1));
    if (!fit || fit.score < min) continue;
    const moved = { ...fit, start: fit.start + from, end, turns: fit.turns.map((i) => i + from), ...(fit.lines ? { lines: fit.lines.map(([a, p, b, q]): [number, number, number, number] => [a + from, p, b + from, q]) } : {}) };
    found.push({ start: moved.start, end, score: fit.score, fit: moved, returns: [5, 10, 20].map((h) => (candles[end + h] ? (candles[end + h]!.close / candles[end]!.close - 1) * 100 : null)) });
  }
  // Count independent occurrences, not the same event read on neighbouring candles.
  const independent: Occurrence[] = [];
  for (const o of found.sort((x, y) => y.score - x.score)) if (!independent.some((p) => o.start <= p.end && p.start <= o.end)) independent.push(o);
  const averages = [0, 1, 2].map((i) => { const r = independent.map((o) => o.returns[i]).filter((v): v is number => v != null); return r.length ? r.reduce((t, v) => t + v, 0) / r.length : null; });
  return { count: independent.length, averages, occurrences: independent.slice(0, 3) };
}
