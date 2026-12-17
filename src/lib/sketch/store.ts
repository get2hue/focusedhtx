// Saved Sketch patterns: each signed-in person's own shapes, kept in Lovable Cloud (row rules scope them to the owner).
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Point } from "./patterns";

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
