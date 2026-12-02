import { et } from "./engine";

export type DailyChart = { chart?: { result?: { timestamp?: number[]; indicators?: { quote?: { high?: (number | null)[]; low?: (number | null)[] }[] } }[] } };
export type HighLow = [number, number];

/** The high and low of the last daily bar before `day` (a New York date): today's unfinished bar never counts. */
export function rangeBefore(json: DailyChart, day: string): HighLow | null {
  const res = json.chart?.result?.[0], q = res?.indicators?.quote?.[0], ts = res?.timestamp;
  if (!Array.isArray(ts) || !q) return null;
  for (let i = ts.length - 1; i >= 0; i--) {
    const t = ts[i], h = q.high?.[i], l = q.low?.[i];
    if (typeof t === "number" && typeof h === "number" && typeof l === "number" && et(t).day < day) return [h, l];
  }
  return null;
}
