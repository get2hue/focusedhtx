// Sketch: the 12 preset shapes, and the one shape comparison that drives scans, overlays and past results.
export type Point = { x: number; y: number };
export type Timeframe = "4H" | "Daily" | "Weekly" | "Monthly";
export type Candle = { time: number; close: number };
const cup = [[0,.72],[.06,.70],[.12,.55],[.20,.32],[.30,.18],[.42,.14],[.54,.18],[.64,.34],[.72,.58],[.78,.70],[.83,.66],[.87,.58],[.91,.60],[.96,.68],[1,.74]];
const flag = [[0,.12],[.10,.30],[.18,.62],[.24,.84],[.30,.86],[.40,.80],[.52,.77],[.64,.74],[.76,.72],[.88,.70],[1,.69]];
const shoulders = [[0,.35],[.08,.38],[.14,.58],[.20,.66],[.27,.42],[.34,.40],[.42,.62],[.50,.90],[.58,.62],[.66,.40],[.73,.42],[.80,.66],[.86,.58],[.93,.38],[1,.35]];
const bottom = [[0,.78],[.10,.50],[.18,.20],[.26,.16],[.36,.42],[.46,.55],[.56,.42],[.66,.17],[.74,.20],[.84,.50],[1,.80]];
const wedge = [[0,.18],[.12,.42],[.22,.30],[.36,.55],[.46,.44],[.60,.66],[.70,.57],[.84,.76],[.92,.70],[1,.80]];
const flip = (p: number[][]) => p.map(([x, y]) => [x ?? 0, 1 - (y ?? 0)]);
export function smooth(control: number[][]): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < control.length - 1; i++) {
    const p0 = control[Math.max(0, i - 1)]!, p1 = control[i]!, p2 = control[i + 1]!, p3 = control[Math.min(control.length - 1, i + 2)]!;
    for (let j = 0; j < 10; j++) {
      const t = j / 10;
      const v = (k: number) => .5 * ((2 * p1[k]!) + (-p0[k]! + p2[k]!) * t + (2 * p0[k]! - 5 * p1[k]! + 4 * p2[k]! - p3[k]!) * t * t + (-p0[k]! + 3 * p1[k]! - 3 * p2[k]! + p3[k]!) * t * t * t);
      points.push({ x: Math.max(0, Math.min(1, v(0))), y: Math.max(0, Math.min(1, v(1))) });
    }
  }
  const last = control.at(-1)!;
  points.push({ x: last[0]!, y: last[1]! });
  return points;
}
const controls: [string, number[][]][] = [
  ["Cup & Handle", cup], ["Bull Flag", flag], ["Bear Flag", flip(flag)], ["Head & Shoulders", shoulders], ["Inverse Head & Shoulders", flip(shoulders)], ["Double Bottom", bottom], ["Double Top", flip(bottom)],
  ["Ascending Triangle", [[0,.30],[.08,.55],[.14,.80],[.22,.45],[.30,.80],[.40,.58],[.50,.80],[.60,.66],[.70,.80],[.80,.72],[.90,.80],[1,.78]]],
  ["Descending Triangle", [[0,.72],[.08,.45],[.14,.20],[.22,.55],[.30,.20],[.40,.42],[.50,.20],[.60,.34],[.70,.20],[.80,.28],[.90,.20],[1,.22]]],
  ["Rising Wedge", wedge], ["Falling Wedge", flip(wedge)], ["V Bottom", [[0,.85],[.20,.60],[.38,.32],[.48,.10],[.58,.30],[.78,.62],[1,.88]]],
];
export const presets = controls.map(([name, points]) => ({ name, points: smooth(points) }));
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
export type Occurrence = { start: number; end: number; score: number; returns: (number | null)[] };
export function historyStats(candles: Candle[], target: number[], length: number) {
  const occurrences: Occurrence[] = [];
  const last = candles.length - length;
  for (let start = 0; start < last; start++) {
    const end = start + length - 1;
    const score = similarity(target, candles.slice(start, end + 1).map((c) => c.close));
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
    groups.set(`${part("year")}-${part("month")}-${part("day")}-${Math.floor((mins - 570) / 240)}`, c);
  }
  return [...groups.values()];
}
