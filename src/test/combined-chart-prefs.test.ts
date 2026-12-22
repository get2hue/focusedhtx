import { describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({ maybeSingle: vi.fn(), upsert: vi.fn(), select: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: api.from } }));
import { timeframeShortcuts, cleanTimeframeFavorites, toggleTimeframeFavorite, loadCombinedChartPrefs, saveCombinedChartPrefs } from "@/lib/combined-chart-prefs";

describe("Combined timeframe favorites", () => {
  it("always offers the requested chart shortcuts without any stars", () => {
    expect(timeframeShortcuts("focused", [])).toEqual([5, 10, 15]);
    expect(timeframeShortcuts("elly", [])).toEqual([5, 10, 15]);
    expect(timeframeShortcuts("potter", [])).toEqual([15, 30, 120]);
  });
  it("adds saved extra stars without duplicating or removing defaults", () => {
    expect(timeframeShortcuts("focused", [15, 60, 30])).toEqual([5, 10, 15, 30, 60]);
    expect(timeframeShortcuts("potter", [120, 45])).toEqual([15, 30, 45, 120]);
    expect(timeframeShortcuts("potter", [240, 10, 60])).toEqual([10, 15, 30, 60, 120, 240]);
  });
  it("keeps valid favorites in timeframe order without duplicates", () => {
    expect(cleanTimeframeFavorites({ focused: [60, 30, 30, 45], elly: [5], potter: [45, 240, 999] })).toEqual({ focused: [30, 60], elly: [5], potter: [45, 240] });
  });
  it("stars and unstars one chart without changing the others", () => {
    const initial = { focused: [15], elly: [10], potter: [30] };
    const starred = toggleTimeframeFavorite(initial, "potter", 45);
    expect(starred).toEqual({ ...initial, potter: [30, 45] });
    expect(toggleTimeframeFavorite(starred, "potter", 45)).toEqual(initial);
    expect(toggleTimeframeFavorite(initial, "focused", 45)).toEqual(initial);
  });
  it("loads the account favorites and selected sizes", async () => {
    api.from.mockReturnValue(api); api.select.mockReturnValue(api);
    api.maybeSingle.mockResolvedValue({ data: { favorites: { focused: [30], elly: [60], potter: [45] }, sizes: { focused: 30, elly: 60, potter: 45 }, background: "grey" }, error: null });
    expect(await loadCombinedChartPrefs()).toEqual({ favorites: { focused: [30], elly: [60], potter: [45] }, sizes: { focused: 30, elly: 60, potter: 45 }, background: "grey" });
  });
  it("saves favorites and active sizes without trusting a supplied user identity", async () => {
    api.from.mockReturnValue(api); api.upsert.mockResolvedValue({ error: null });
    await saveCombinedChartPrefs({ favorites: { focused: [30], elly: [], potter: [45] }, sizes: { focused: 30, elly: 10, potter: 45 }, background: "cream" });
    expect(api.upsert).toHaveBeenCalledWith(expect.objectContaining({ favorites: { focused: [30], elly: [], potter: [45] }, sizes: { focused: 30, elly: 10, potter: 45 }, background: "cream" }), { onConflict: "user_id" });
    expect(api.upsert.mock.calls.at(-1)![0]).not.toHaveProperty("user_id");
  });
  it("uses Standard when an account has no background choice", async () => {
    api.from.mockReturnValue(api); api.select.mockReturnValue(api);
    api.maybeSingle.mockResolvedValue({ data: { favorites: {}, sizes: {} }, error: null });
    expect((await loadCombinedChartPrefs())?.background).toBe("");
  });
  it("reports profile-save failures rather than pretending they were saved", async () => {
    api.upsert.mockResolvedValue({ error: new Error("save failed") });
    await expect(saveCombinedChartPrefs({ favorites: { focused: [], elly: [], potter: [] }, sizes: { focused: 15, elly: 10, potter: 30 }, background: "" })).rejects.toThrow("save failed");
  });
});
