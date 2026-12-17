// Sketch: the 12 preset shapes, and the one shape comparison (closing line and candles) that drives scans, overlays and past results.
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
export type Occurrence = { start: number; end: number; score: number; returns: (number | null)[] };
export function historyStats(candles: Candle[], target: number[], length: number) {
  const occurrences: Occurrence[] = [];
  const last = candles.length - length;
  for (let start = 0; start < last; start++) {
    const end = start + length - 1;
    const score = matchScore(target, candles.slice(start, end + 1));
    if (score >= 80) occurrences.push({ start, end, score, returns: [5, 10, 20].map((h) => (candles[end + h] ? (candles[end + h]!.close / candles[end]!.close - 1) * 100 : null)) });
  }
  // Count independent occurrences, not dozens of adjacent windows of the same event.
  const independent: Occurrence[] = [];
  for (const o of [...occurrences].sort((a, b) => b.score - a.score)) if (!independent.some((p) => Math.abs(p.start - o.start) < length)) independent.push(o);
  const averages = [0, 1, 2].map((i) => { const r = independent.map((o) => o.returns[i]).filter((v): v is number => v != null); return r.length ? r.reduce((s, v) => s + v, 0) / r.length : null; });
  return { count: independent.length, averages, occurrences: independent.slice(0, 3) };
}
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
