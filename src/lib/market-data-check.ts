import { et } from "./elly/engine";

export type PriceBar = { t: number; o: number; h: number; l: number; c: number };
export type PriceAudit = { bars: PriceBar[]; issues: string[] };
/** Validation never moves a wick or substitutes a price. Missing Yahoo rows are omitted. */
/** With `interval`, a still-forming last row whose own prices contradict each other (Yahoo's daily row can open above its
 *  high mid-session) is omitted like a missing row instead of failing the whole history; closed rows are always judged. */
export function auditYahooCandles(json: unknown, symbol: string, now = Date.now() / 1000, interval?: string): PriceAudit {
  const r = (json as { chart?: { result?: { meta?: { symbol?: string }; timestamp?: unknown[]; indicators?: { quote?: Record<string, unknown[]>[] } }[] } })?.chart?.result?.[0];
  const q = r?.indicators?.quote?.[0], bars: PriceBar[] = [], issues: string[] = [];
  if (r?.meta?.symbol && r.meta.symbol.toUpperCase() !== symbol.toUpperCase()) issues.push("wrong symbol");
  if (!Array.isArray(r?.timestamp) || !q) return { bars, issues: [...issues, "missing candles"] };
  let prev = -Infinity;
  for (let i = 0; i < r.timestamp.length; i++) {
    const t = r.timestamp[i], values = [q["open"]?.[i], q["high"]?.[i], q["low"]?.[i], q["close"]?.[i]];
    if (values.some(v => v == null)) continue;
    if (typeof t !== "number" || !Number.isFinite(t) || t <= prev || t > now + 60) { issues.push("invalid candle time"); continue; }
    prev = t;
    if (!values.every(v => typeof v === "number" && Number.isFinite(v) && v > 0)) { issues.push("invalid candle price"); continue; }
    const [o, h, l, c] = values as [number, number, number, number];
    if (h < Math.max(o, c) || l > Math.min(o, c) || h < l) {
      if (!(interval && i === r.timestamp.length - 1 && !isClosed(t, interval, now))) issues.push("invalid OHLC bounds");
      continue;
    }
    bars.push({ t, o, h, l, c });
  }
  if (!bars.length) issues.push("no usable candles");
  return { bars, issues: [...new Set(issues)] };
}

/** Yahoo ends daily, weekly and monthly feeds with a snapshot row stamped at the last trade: a second row for the candle
 *  still forming, carrying that day's open and low, so it breaks its own bounds (open under the low). It is not a candle;
 *  the row before it is. Returns the reply without it; nothing else is touched. */
export function dropSnapshotRow<T>(json: T, interval: string): T {
  if (!["1d", "1wk", "1mo"].includes(interval)) return json;
  const r = (json as { chart?: { result?: { timestamp?: unknown[]; indicators?: Record<string, Record<string, unknown[]>[] | undefined> }[] } })?.chart?.result?.[0];
  const ts = r?.timestamp;
  if (!Array.isArray(ts) || ts.length < 2) return json;
  const a = ts[ts.length - 2], b = ts[ts.length - 1];
  if (typeof a !== "number" || typeof b !== "number") return json;
  const da = et(a).day, db = et(b).day;
  const same = interval === "1mo" ? da.slice(0, 7) === db.slice(0, 7) : interval === "1wk" ? b - a < 7 * 86400 && et(b).dow >= et(a).dow : da === db;
  if (!same) return json;
  ts.pop();
  for (const group of Object.values(r?.indicators ?? {})) for (const row of group ?? []) for (const list of Object.values(row)) if (Array.isArray(list) && list.length === ts.length + 1) list.pop();
  return json;
}

export function liveMarketNow(now = Date.now() / 1000): boolean {
  const e = et(now); return e.dow >= 1 && e.dow <= 5 && e.min >= 240 && e.min < 960;
}
export function marketHistoryTtl(now = Date.now() / 1000): number { return liveMarketNow(now) ? 60_000 : 600_000; }

function isClosed(t: number, interval: string, now: number) {
  const day = et(t).day, today = et(now).day;
  if (interval === "1mo") return day.slice(0, 7) < today.slice(0, 7);
  if (interval === "1wk") return t + 7 * 86400 < now;
  if (interval === "1d") return day < today;
  const minutes = Number.parseInt(interval, 10) * (interval.endsWith("h") ? 60 : 1);
  return t + minutes * 60 + 30 <= now;
}
/** Compare actual OHLC for up to 12 closed bars. The forming candle is not frozen to an older copy. */
export function compareYahooCandles(a: PriceBar[], b: PriceBar[], interval: string, now = Date.now() / 1000, allClosed = false) {
  // A cached verifier may stop earlier than the newest response. Compare their shared closed window.
  const through = Math.min(a.at(-1)?.t ?? 0, b.at(-1)?.t ?? 0);
  const eligible = a.filter(v => (allClosed || v.t <= through) && isClosed(v.t, interval, now));
  const closed = allClosed ? eligible : eligible.slice(-12), other = new Map(b.map(v => [v.t, v]));
  let compared = 0;
  const issues: string[] = [];
  if (allClosed) {
    const primaryTimes = new Set(a.map(v => v.t));
    if (b.some(v => isClosed(v.t, interval, now) && !primaryTimes.has(v.t))) issues.push("closed candle missing from first feed");
  }
  for (const bar of closed) {
    const v = other.get(bar.t);
    if (!v) { issues.push("closed candle missing from second feed"); continue; }
    compared++;
    for (const key of ["o", "h", "l", "c"] as const) {
      // One cent or 0.02% permits feed rounding, not a materially different candle.
      if (Math.abs(bar[key] - v[key]) > Math.max(0.01, Math.abs(bar[key]) * 0.0002)) issues.push("closed candle differs from second feed");
    }
  }
  return { compared, issues: [...new Set(issues)] };
}