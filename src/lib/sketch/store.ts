// Saved Sketch patterns: each signed-in person's own shapes, kept in Lovable Cloud (row rules scope them to the owner).
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { FIT, type Point } from "./patterns";

export type SavedPattern = { id: string; name: string; points: Point[] };
const points = z.array(z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })).min(2).max(400);

export async function listPatterns(): Promise<SavedPattern[]> {
  const { data, error } = await supabase.from("sketch_patterns").select("id,name,points").order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error("Saved patterns could not be loaded.");
  return (data ?? []).flatMap((p) => { const parsed = points.safeParse(p.points); return parsed.success ? [{ id: p.id, name: p.name, points: parsed.data }] : []; });
}
export async function savePattern(input: { name: string; points: Point[] }): Promise<void> {
  const name = input.name.trim().slice(0, 60), shape = points.parse(input.points);
  if (!name) throw new Error("Give the pattern a name.");
  const { error } = await supabase.from("sketch_patterns").insert({ name, points: shape });
  if (error) throw new Error("Your pattern could not be saved. Please try again.");
}
export async function deletePattern(id: string): Promise<void> {
  const { error } = await supabase.from("sketch_patterns").delete().eq("id", id);
  if (error) throw new Error("Your pattern could not be deleted.");
}

// Scan tracking: one row per scan run and one per result a person saved or dismissed (row rules: own rows, the owner reads all).
export type Verdict = "saved" | "dismissed";
export type TrackedScan = { id: string; pattern: string; timeframe: string; window_len: number; threshold: number; scanned: number; matches: number; status: string; created_at: string };
export type TrackedMark = { scan_id: string; ticker: string; timeframe: string; verdict: string; score: number; price: number | null; created_at: string };
/** How far back the stats look. */
export const TRACK_DAYS = 30;

/** One row per search; a search covers every timeframe, so it is recorded as "All" with the longest stretch a pattern may span. */
export async function startScan(input: { pattern: string; threshold: number }): Promise<string> {
  const { data, error } = await supabase.from("sketch_scans").insert({ pattern: input.pattern.slice(0, 60) || "Custom drawing", timeframe: "All", window_len: FIT.look, threshold: Math.round(input.threshold) }).select("id").single();
  if (error) throw new Error("The scan could not be recorded.");
  return data.id;
}
export async function finishScan(id: string, result: { scanned: number; matches: number; topScore: number | null; status: "done" | "stopped" }): Promise<void> {
  const { error } = await supabase.from("sketch_scans").update({ scanned: result.scanned, matches: result.matches, top_score: result.topScore, status: result.status }).eq("id", id);
  if (error) throw new Error("The scan result could not be recorded.");
}
export async function markResult(input: { scanId: string; ticker: string; timeframe: string; verdict: Verdict; score: number; price: number }): Promise<void> {
  const { error } = await supabase.from("sketch_marks").upsert({ scan_id: input.scanId, ticker: input.ticker, timeframe: input.timeframe, verdict: input.verdict, score: input.score, price: input.price }, { onConflict: "scan_id,ticker,timeframe" });
  if (error) throw new Error("Your choice could not be saved. Please try again.");
}
export async function unmarkResult(input: { scanId: string; ticker: string; timeframe: string }): Promise<void> {
  const { error } = await supabase.from("sketch_marks").delete().eq("scan_id", input.scanId).eq("ticker", input.ticker).eq("timeframe", input.timeframe);
  if (error) throw new Error("Your choice could not be undone. Please try again.");
}
/** The last TRACK_DAYS of scans and marks (newest first, 1,000 each at most). */
export async function loadTracking(): Promise<{ scans: TrackedScan[]; marks: TrackedMark[] }> {
  const since = new Date(Date.now() - TRACK_DAYS * 86400000).toISOString();
  const [scans, marks] = await Promise.all([
    supabase.from("sketch_scans").select("id,pattern,timeframe,window_len,threshold,scanned,matches,status,created_at").gte("created_at", since).order("created_at", { ascending: false }).order("id").limit(1000),
    supabase.from("sketch_marks").select("scan_id,ticker,timeframe,verdict,score,price,created_at").gte("created_at", since).order("created_at", { ascending: false }).order("id").limit(1000),
  ]);
  if (scans.error || marks.error) throw new Error("Scan stats could not be loaded.");
  return { scans: scans.data ?? [], marks: marks.data ?? [] };
}
