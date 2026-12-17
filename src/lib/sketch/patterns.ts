// Sketch: the 12 preset shapes, and the one shape comparison (closing line and candles) that drives scans, overlays and past results.
export type Point = { x: number; y: number };
export type Timeframe = "4H" | "Daily" | "Weekly" | "Monthly";
export type Candle = { time: number; open: number; high: number; low: number; close: number };
// Each preset is traced from the user's reference sheet (pixel positions, y growing downwards): the price line,
// the trendlines that frame it, and the tip of the breakout arrow. Sharp turns are kept, only the cup is round.
type Trace = { name: string; line: number[][]; lines?: number[][][]; tip: number[] };
const arc = Array.from({ length: 25 }, (_, i) => { const a = Math.PI * i / 24; return [482 - 104 * Math.cos(a), 310 + 103 * Math.sin(a)]; });
const shoulders: Trace = { name: "Head and Shoulders", line: [[85,388],[118,313],[150,388],[204,257],[262,388],[291,313],[325,388]], tip: [340,420] };
const flag: Trace = { name: "Flag", line: [[55,796],[112,622],[130,692],[148,645],[165,715],[183,662],[198,738],[215,672]], lines: [[[108,620],[218,682]],[[106,690],[203,742]]], tip: [245,545] };
/** The same pattern upside down, around the middle of its price line. */
const mirror = (t: Trace, name: string): Trace => {
  const ys = t.line.map((p) => p[1]!), sum = Math.min(...ys) + Math.max(...ys), f = (p: number[]) => [p[0]!, sum - p[1]!];
  return { name, line: t.line.map(f), tip: f(t.tip), ...(t.lines ? { lines: t.lines.map((l) => l.map(f)) } : {}) };
};
const traces: Trace[] = [
  shoulders,
  { name: "Cup and Handle", line: [...arc, [598,286],[662,326]], lines: [[[598,280],[668,313]],[[588,305],[656,340]]], tip: [692,268] },
  { name: "Double Top", line: [[728,415],[782,270],[816,345],[849,270],[890,395]], tip: [905,440] },
  { name: "Double Bottom", line: [[978,260],[1032,403],[1066,330],[1099,403],[1140,280]], tip: [1155,235] },
  { name: "Triangle", line: [[1205,436],[1262,253],[1280,385],[1315,272],[1338,360],[1365,292],[1378,345],[1393,300]], lines: [[[1255,249],[1420,312]],[[1260,393],[1420,331]]], tip: [1413,250] },
  flag,
  { name: "Wedge", line: [[295,560],[362,715],[398,632],[420,690],[445,632],[468,668],[490,630],[512,663]], lines: [[[307,637],[565,625]],[[315,733],[568,642]]], tip: [535,698] },
  { name: "Pennant", line: [[590,780],[633,612],[688,700],[697,628],[733,686],[750,642],[778,668],[783,652]], lines: [[[625,608],[823,654]],[[675,707],[823,654]]], tip: [797,582] },
  { name: "Ascending Triangle", line: [[853,770],[905,632],[935,712],[962,632],[988,693],[1010,632],[1030,675],[1048,632],[1058,660],[1072,632]], lines: [[[897,630],[1075,630]],[[913,729],[1072,658]]], tip: [1092,592] },
  { name: "Descending Triangle", line: [[1175,590],[1220,730],[1252,648],[1275,730],[1303,672],[1325,730],[1345,690],[1360,730],[1372,705],[1390,730]], lines: [[[1227,636],[1385,705]],[[1213,731],[1392,731]]], tip: [1410,772] },
  mirror(shoulders, "Inverse Head and Shoulders"),
  mirror(flag, "Bear Flag"),
];
export type Preset = { name: string; points: Point[]; lines: [Point, Point][]; arrow: [Point, Point]; breakout: "up" | "down" };
/** Fits a trace and its marks into the 0–1 drawing box, up being a higher price. */
function build(t: Trace): Preset {
  const all = [...t.line, ...(t.lines ?? []).flat(), t.tip], xs = all.map((p) => p[0]!), ys = all.map((p) => p[1]!);
  const x0 = Math.min(...xs), w = Math.max(...xs) - x0, y0 = Math.min(...ys), h = Math.max(...ys) - y0;
  const at = (p: number[]): Point => ({ x: (p[0]! - x0) / w, y: 1 - (p[1]! - y0) / h });
  const end = t.line.at(-1)!;
  return { name: t.name, points: t.line.map(at), lines: (t.lines ?? []).map((l) => [at(l[0]!), at(l[1]!)]), arrow: [at(end), at(t.tip)], breakout: t.tip[1]! < end[1]! ? "up" : "down" };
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
/** The score every scan, card and past result uses: the closing-price line and the candles must both look like the shape. */
export function matchScore(target: number[], candles: Candle[]): number {
  return (similarity(target, candles.map((c) => c.close)) + candleFit(target, candles)) / 2;
}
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
