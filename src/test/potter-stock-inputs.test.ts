import { afterEach, describe, expect, it, vi } from "vitest";
import { loadStockInputs, preloadStockInputs } from "@/lib/potter/data";
import { aggregate } from "@/lib/potter/engine";

afterEach(() => vi.unstubAllGlobals());

describe("Potter stock inputs", () => {
  it("loads four real feeds in two accepted batches and keeps five-minute confirmation separate from half-hour history", async () => {
    const at = Date.UTC(2026, 11, 23, 14) / 1000;
    const chart = (step: number, count: number) => ({ chart: { result: [{ timestamp: Array.from({ length: count }, (_, i) => at + i * step), indicators: { quote: [{ open: Array<number>(count).fill(100), high: Array<number>(count).fill(101), low: Array<number>(count).fill(99), close: Array.from({ length: count }, (_, i) => 100 + i / 100) }] } }] } });
    const calls: URL[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const u = new URL(url, "http://localhost:8080"); calls.push(u);
      const ranges = u.searchParams.get("ranges")!.split(",");
      expect(ranges.length).toBeLessThanOrEqual(2);
      return Response.json({ feeds: { TEST_INPUTS: Object.fromEntries(ranges.map((r) => [r, chart(r === "potter-m" ? 300 : 1800, r === "potter-m" ? 6 : 2)])) } });
    }));
    await preloadStockInputs(["TEST_INPUTS"]);
    const inputs = await loadStockInputs("TEST_INPUTS");
    expect(calls.map((u) => u.searchParams.get("ranges"))).toEqual(["potter-h,potter-30", "potter-m,potter-mo"]);
    expect(inputs.fine.map((b) => b.t)).toEqual(Array.from({ length: 6 }, (_, i) => at + i * 300));
    expect(aggregate(inputs.fine, "15m").map((b) => b.c)).toEqual([100.02, 100.05]);
    expect(inputs.hourly).toHaveLength(2);
    expect(inputs.monthly).toHaveLength(2);
  });
});