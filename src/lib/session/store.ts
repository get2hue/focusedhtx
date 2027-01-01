// Reads and writes of the session log (the signed-in person's own records).
import { supabase } from "@/integrations/supabase/client";
import type { Row } from "./patterns";
import { SESSION_CONFIG, settled, type Dir, type LiveSeen, type LogPage, type Result, type Scored, type Span, type Verdict } from "./log";

const sec = (s: string | null) => (s == null ? null : Date.parse(s) / 1000);
export const iso = (t: number) => new Date(t * 1000).toISOString();
const KEY = "user_id,day,page,key";
const isDir = (v: string): v is Dir => v === "LONG" || v === "SHORT";

export type Stored = LiveSeen & { result: Result | null; verdict: Verdict | null };
export type DayLog = { rows: Map<string, Stored>; spans: Span[] };

/** One page's record of one day: every entry kept so far and when the page was open. */
export async function loadDay(page: LogPage, day: string): Promise<DayLog> {
  const rows = new Map<string, Stored>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("session_entries").select("key, symbol, dir, setup, tf, fired_at, shown_at, entry, stop, target, result, verdict")
      .eq("page", page).eq("day", day).order("id").range(from, from + 999);
    if (error) throw error;
    for (const r of data) if (isDir(r.dir)) rows.set(r.key, { key: r.key, symbol: r.symbol, dir: r.dir, setup: r.setup, tf: r.tf, firedAt: sec(r.fired_at), shownAt: sec(r.shown_at), entry: r.entry, stop: r.stop, target: r.target, result: r.result as Result | null, verdict: r.verdict as Verdict | null });
    if (data.length < 1000) break;
  }
  const { data, error } = await supabase.from("session_watch_spans").select("from_at, to_at").eq("page", page).eq("day", day).order("from_at");
  if (error) throw error;
  return { rows, spans: data.map((s) => ({ from: Date.parse(s.from_at) / 1000, to: Date.parse(s.to_at) / 1000 })) };
}

export async function saveSpan(page: LogPage, day: string, span: Span): Promise<void> {
  const { error } = await supabase.from("session_watch_spans").upsert({ page, day, from_at: iso(span.from), to_at: iso(span.to) }, { onConflict: "user_id,page,from_at" });
  if (error) throw error;
}

export type EntryWrite = {
  key: string; symbol: string; dir: Dir; setup: string; tf: string;
  fired_at?: string | null; shown_at?: string | null; entry?: number | null; stop?: number | null; target?: number | null;
  result?: Result | null; best_pct?: number | null; verdict?: Verdict | null; delay_min?: number | null;
};
/** Adds or updates entries; an update only writes the fields it carries. Rows of one call must carry the same fields. */
export async function saveEntries(page: LogPage, day: string, rows: readonly EntryWrite[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase.from("session_entries").upsert(rows.slice(i, i + 200).map((r) => ({ ...r, page, day })), { onConflict: KEY });
    if (error) throw error;
  }
}

/** Writes a scored session: the replayed entries with their verdicts, and removes the live rows that do not belong to the day. */
export async function saveScored(page: LogPage, day: string, rows: readonly Scored[], drop: readonly string[]): Promise<void> {
  await saveEntries(page, day, rows.map((r) => ({
    key: r.key, symbol: r.symbol, dir: r.dir, setup: r.setup, tf: r.tf, fired_at: iso(r.firedAt), shown_at: r.shownAt == null ? null : iso(r.shownAt),
    entry: r.entry, stop: r.stop, target: r.target, result: r.result, best_pct: r.bestPct, verdict: r.verdict, delay_min: r.delayMin,
  })));
  for (let i = 0; i < drop.length; i += 100) {
    const { error } = await supabase.from("session_entries").delete().eq("page", page).eq("day", day).in("key", drop.slice(i, i + 100));
    if (error) throw error;
  }
}

/** Earlier entries of a page that are still open, so their outcome can be brought up to date. */
export async function loadOpen(page: LogPage, before: string): Promise<(Stored & { day: string })[]> {
  // Every open entry of the sessions the review looks back over, read in pages: a cap left the older ones open for good.
  const out: (Stored & { day: string })[] = [], since = reviewSince();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("session_entries").select("id, day, key, symbol, dir, setup, tf, fired_at, shown_at, entry, stop, target, result, verdict")
      .eq("page", page).eq("result", "OPEN").lt("day", before).gte("day", since).not("fired_at", "is", null).order("id").range(from, from + 999);
    if (error) throw error;
    for (const r of data) if (isDir(r.dir)) out.push({ day: r.day, key: r.key, symbol: r.symbol, dir: r.dir, setup: r.setup, tf: r.tf, firedAt: sec(r.fired_at), shownAt: sec(r.shown_at), entry: r.entry, stop: r.stop, target: r.target, result: r.result as Result | null, verdict: r.verdict as Verdict | null });
    if (data.length < 1000) break;
  }
  return out;
}
/** The first calendar day the review reads: twice the sessions it shows, to cover weekends and holidays. */
const reviewSince = () => new Date(Date.now() - SESSION_CONFIG.days * 2 * 86400_000).toISOString().slice(0, 10);

const toRow = (r: { page: string; day: string; symbol: string; dir: string; setup: string; tf: string; fired_at: string | null; verdict: string | null; result: string | null; delay_min: number | null; best_pct: number | null }): Row[] =>
  isDir(r.dir) ? [{ page: r.page as LogPage, day: r.day, symbol: r.symbol, dir: r.dir, setup: r.setup, tf: r.tf, firedAt: sec(r.fired_at), verdict: settled(r.page as LogPage, r.verdict as Verdict, r.delay_min), result: (r.result as Result | null) ?? "OPEN", delayMin: r.delay_min, bestPct: r.best_pct }] : [];
const toEllyRow = (r: { day: string; symbol: string; dir: string; fired_at: string | null; early: boolean | null; verdict: string | null; result: string | null; delay_min: number | null; best_pct: number | null }): Row[] =>
  isDir(r.dir) ? [{ page: "ellyd", day: r.day, symbol: r.symbol, dir: r.dir, setup: r.early ? "Trend starting" : "Full setup", tf: "10m", firedAt: sec(r.fired_at), verdict: r.verdict as Verdict, result: r.result === "T1" ? "WIN" : r.result === "STOP" ? "LOSS" : "OPEN", delayMin: r.delay_min, bestPct: r.best_pct }] : [];

/** Reads a whole result in pages of 1,000: the first page says how many there are, the rest are asked for together. */
async function allPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown; count: number | null }>): Promise<T[]> {
  const first = await page(0, 999);
  if (first.error || !first.data) throw first.error ?? new Error("The review did not load.");
  const total = first.count ?? first.data.length, rest: PromiseLike<{ data: T[] | null; error: unknown; count: number | null }>[] = [];
  for (let from = 1000; from < total; from += 1000) rest.push(page(from, from + 999));
  const more = await Promise.all(rest);
  for (const m of more) if (m.error || !m.data) throw m.error ?? new Error("The review did not load.");
  return [...first.data, ...more.flatMap((m) => m.data ?? [])];
}
const ENTRY_COLS = "id, page, day, symbol, dir, setup, tf, fired_at, verdict, result, delay_min, best_pct";
const ELLY_COLS = "id, day, symbol, dir, fired_at, early, verdict, result, delay_min, best_pct";

/** Every judged entry of the given sessions on all four pages (EllyD from its own lane record). */
export async function loadReview(days: readonly string[]): Promise<Row[]> {
  if (!days.length) return [];
  const [entries, elly] = await Promise.all([
    allPages((from, to) => supabase.from("session_entries").select(ENTRY_COLS, { count: "exact" }).in("day", [...days]).not("verdict", "is", null).order("id").range(from, to)),
    allPages((from, to) => supabase.from("elly_setup_tracks").select(ELLY_COLS, { count: "exact" }).in("day", [...days]).not("verdict", "is", null).not("fired_at", "is", null).order("id").range(from, to)),
  ]);
  return [...entries.flatMap(toRow), ...elly.flatMap(toEllyRow)];
}

/** Which sessions have been replayed, as "day:page": kept with the account, so every device knows. */
export async function loadReplays(days: readonly string[]): Promise<Set<string>> {
  if (!days.length) return new Set();
  const { data, error } = await supabase.from("session_replays").select("day, page").in("day", [...days]);
  if (error) throw error;
  return new Set(data.map((r) => `${r.day}:${r.page}`));
}
export async function saveReplay(page: "potter" | "matty", day: string, entries: number, failed: number): Promise<void> {
  const { error } = await supabase.from("session_replays").upsert({ day, page, entries, failed, replayed_at: new Date().toISOString() }, { onConflict: "user_id,day,page" });
  if (error) throw error;
}

/** How each kind of Potter entry (setup on a timeframe) went over the recorded sessions: finished entries only. */
export async function loadPotterRecord(): Promise<Record<string, { wins: number; losses: number }>> {
  const rows = await allPages((from, to) => supabase.from("session_entries").select("id, setup, tf, result", { count: "exact" }).eq("page", "potter").gte("day", reviewSince()).in("result", ["WIN", "LOSS"]).order("id").range(from, to));
  const out: Record<string, { wins: number; losses: number }> = {};
  for (const r of rows) { const o = (out[`${r.setup}|${r.tf}`] ??= { wins: 0, losses: 0 }); if (r.result === "WIN") o.wins += 1; else o.losses += 1; }
  return out;
}

