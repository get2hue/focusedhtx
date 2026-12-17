// Which charts have their zones switched on, kept with the signed-in person's account so the choice
// follows them from one device to another. Each page keeps its own list.
import { supabase } from "@/integrations/supabase/client";
import { customMarketSymbol } from "./market-symbol";

export type ZonePage = "focused" | "combined";
const MAX = 300;
// Combined now defaults on. The marker distinguishes explicit off choices from old on-only lists.
export const COMBINED_ZONES_DEFAULT = "*";
export function combinedZonesOff(list: unknown): string[] {
  return Array.isArray(list) && list.includes(COMBINED_ZONES_DEFAULT) ? cleanZoneList(list) : [];
}
const cleanPageList = (page: ZonePage, list: unknown): string[] => page === "combined"
  ? [COMBINED_ZONES_DEFAULT, ...combinedZonesOff(list)] : cleanFocusedZoneList(list);

/** Focused defaults on; ! switches the default off, with ticker exceptions in either direction. */
export function cleanFocusedZoneList(list: unknown): string[] {
  if (!Array.isArray(list) || !list.includes("*")) return ["*"];
  return ["*", ...(list.includes("!") ? ["!"] : []), ...cleanZoneList(list)];
}

/** Only real ticker names, each once. */
export function cleanZoneList(list: unknown): string[] {
  const names = (Array.isArray(list) ? list : []).filter((s): s is string => typeof s === "string" && customMarketSymbol.safeParse(s).success);
  return [...new Set(names)].slice(0, MAX);
}

/** The saved list for a page; null when this page's choice was never saved. */
export async function loadZonePrefs(page: ZonePage): Promise<string[] | null> {
  const { data, error } = await supabase.from("zone_prefs").select("focused, combined").maybeSingle();
  if (error) throw error;
  const list = data?.[page];
  return list == null ? null : cleanPageList(page, list);
}

export async function saveZonePrefs(page: ZonePage, list: readonly string[]): Promise<void> {
  const row = page === "focused" ? { focused: cleanPageList(page, list) } : { combined: cleanPageList(page, list) };
  const { error } = await supabase.from("zone_prefs").upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw error;
}
