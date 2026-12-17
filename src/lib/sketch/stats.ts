// Sketch's scan record, summed up: do stricter scans (a higher minimum match) return fewer results that get saved more often?
export type ScanRow = { id: string; threshold: number; matches: number; status: string };
export type MarkRow = { scan_id: string; verdict: string; score: number };
/** A scan at or above this minimum match counts as strict. */
export const STRICT_AT = 80;
export type ScanGroup = {
  runs: number; matches: number; perRun: number | null; empty: number;
  saved: number; dismissed: number;
  /** Saved as a share of the results someone judged (saved or dismissed), 0–100. */
  saveRate: number | null;
  savedScore: number | null; dismissedScore: number | null;
};
const mean = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : null);
function group(scans: ScanRow[], marks: MarkRow[]): ScanGroup {
  const ids = new Set(scans.map((s) => s.id)), mine = marks.filter((m) => ids.has(m.scan_id));
  const saved = mine.filter((m) => m.verdict === "saved"), dismissed = mine.filter((m) => m.verdict === "dismissed");
  const matches = scans.reduce((s, x) => s + x.matches, 0), judged = saved.length + dismissed.length;
  return {
    runs: scans.length, matches, perRun: scans.length ? matches / scans.length : null, empty: scans.filter((s) => s.matches === 0).length,
    saved: saved.length, dismissed: dismissed.length, saveRate: judged ? (100 * saved.length) / judged : null,
    savedScore: mean(saved.map((m) => m.score)), dismissedScore: mean(dismissed.map((m) => m.score)),
  };
}
/** Finished and stopped scans only; one still running has no result yet. */
export function scanStats(scans: ScanRow[], marks: MarkRow[]) {
  const ended = scans.filter((s) => s.status !== "running");
  return { all: group(ended, marks), strict: group(ended.filter((s) => s.threshold >= STRICT_AT), marks), loose: group(ended.filter((s) => s.threshold < STRICT_AT), marks) };
}
