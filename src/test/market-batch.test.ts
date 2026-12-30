import { describe, expect, it } from "vitest";
import { priceBatches, PRICE_BATCH_RANGES, PRICE_BATCH_SYMBOLS } from "@/lib/market-batch";
import { preload, takePreloaded } from "@/lib/potter/data";
import { vi } from "vitest";
describe("shared price batch limits", () => {
  it("keeps every requested feed while splitting seven tickers and three ranges into accepted requests", () => {
    const symbols = ["A", "B", "C", "D", "E", "F", "G"], ranges = ["potter-h", "potter-30", "potter-m"];
    const parts = priceBatches(symbols, ranges);
    expect(parts).toHaveLength(4);
    expect(parts.every((p) => p.symbols.length <= PRICE_BATCH_SYMBOLS && p.ranges.length <= PRICE_BATCH_RANGES)).toBe(true);
    expect(parts.flatMap((p) => p.symbols.flatMap((s) => p.ranges.map((r) => `${s}:${r}`))).sort()).toEqual(symbols.flatMap((s) => ranges.map((r) => `${s}:${r}`)).sort());
  });
  it("preloads oversized history requests without single-ticker fallbacks or lost feeds", async () => {
    const calls: URL[] = [], symbols = Array.from({ length: 7 }, (_, i) => `BATCH_TEST${i}`);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const u = new URL(url, "http://localhost"); calls.push(u);
      const syms = u.searchParams.get("symbols")!.split(","), ranges = u.searchParams.get("ranges")!.split(",");
      return Response.json({ feeds: Object.fromEntries(syms.map((s) => [s, Object.fromEntries(ranges.map((r) => [r, { symbol: s, range: r }]))])) });
    }));
    try {
      await preload(symbols, ["potter-h", "potter-30", "potter-m"]);
      expect(calls).toHaveLength(4);
      for (const s of symbols) for (const r of ["potter-h", "potter-30", "potter-m"] as const) expect(takePreloaded(s, r)).toEqual({ symbol: s, range: r });
    } finally { vi.unstubAllGlobals(); }
  });
});
