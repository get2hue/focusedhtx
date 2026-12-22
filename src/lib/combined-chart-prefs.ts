import { supabase } from "@/integrations/supabase/client";
import { cleanSizes, TRIO, type Panel, type Sizes } from "./trio";
import { DEFAULT_CHART_BG, isChartBg, type ChartBgId } from "./chart-bg";

export type TimeframeFavorites = Record<Panel, number[]>;
export const EMPTY_TIMEFRAME_FAVORITES: TimeframeFavorites = { focused: [], elly: [], potter: [] };
/** Always-visible shortcuts; saved stars add sizes without replacing these defaults. */
export const DEFAULT_TIMEFRAME_SHORTCUTS: TimeframeFavorites = { focused: [5, 10, 15], elly: [5, 10, 15], potter: [15, 30, 120] };
export function timeframeShortcuts(panel: Panel, favorites: readonly number[]): number[] {
  // Always smallest to largest, so a starred size sits between its neighbours (45 min after 30 min, before 2 hr).
  return TRIO[panel].choices.filter((m) => DEFAULT_TIMEFRAME_SHORTCUTS[panel].includes(m) || favorites.includes(m)).sort((a, b) => a - b);
}
export function cleanTimeframeFavorites(value: unknown): TimeframeFavorites {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const pick = (panel: Panel) => TRIO[panel].choices.filter((m) => Array.isArray(raw[panel]) && raw[panel].includes(m));
  return { focused: pick("focused"), elly: pick("elly"), potter: pick("potter") };
}
export function toggleTimeframeFavorite(favorites: TimeframeFavorites, panel: Panel, minutes: number): TimeframeFavorites {
  if (!(TRIO[panel].choices as readonly number[]).includes(minutes)) return favorites;
  const list = favorites[panel];
  return cleanTimeframeFavorites({ ...favorites, [panel]: list.includes(minutes) ? list.filter((m) => m !== minutes) : [...list, minutes] });
}
export type CombinedChartPrefs = { favorites: TimeframeFavorites; sizes: Sizes; background: ChartBgId };
export async function loadCombinedChartPrefs(): Promise<CombinedChartPrefs | null> {
  const { data, error } = await supabase.from("combined_chart_prefs").select("favorites, sizes, background").maybeSingle();
  if (error) throw error;
  return data ? { favorites: cleanTimeframeFavorites(data.favorites), sizes: cleanSizes(data.sizes), background: isChartBg(data.background) ? data.background : DEFAULT_CHART_BG } : null;
}
export async function saveCombinedChartPrefs(prefs: CombinedChartPrefs): Promise<void> {
  const { error } = await supabase.from("combined_chart_prefs").upsert({ favorites: cleanTimeframeFavorites(prefs.favorites), sizes: cleanSizes(prefs.sizes), background: isChartBg(prefs.background) ? prefs.background : DEFAULT_CHART_BG, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw error;
}
