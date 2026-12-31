import { describe, expect, it, vi } from "vitest";
import { feedNotice, guardNoSource, knownNoSource, markNoSource, NoSourceError, readNoSource, reportableFailures, staleSymbols } from "@/lib/no-source";
import { auditYahooCandles, dropSnapshotRow } from "@/lib/market-data-check";

const at = (d: string) => Date.parse(d) / 1000;
describe("tickers without a price source", () => {
  it("reads the route's answer and does not ask again", () => {
    expect(readNoSource({ noSource: true, lastTrade: 5 })).toEqual({ lastTrade: 5 });
    expect(readNoSource({ chart: {} })).toBeNull();
    expect(() => guardNoSource("GONE1", { noSource: true, lastTrade: at("2026-11-06T21:00:00Z") })).toThrow(NoSourceError);
    expect(knownNoSource("GONE1")).not.toBeNull();
    expect(() => guardNoSource("GONE1")).toThrow(NoSourceError);
    expect(() => guardNoSource("FINE1")).not.toThrow();
  });
  it("forgets after six hours so a returning ticker is found again", () => {
    markNoSource("GONE2", null, 0);
    expect(knownNoSource("GONE2", 7 * 3600 * 1000)).toBeNull();
  });
  it("does not pull a chart or batch again after confirmed missing recent candles", async () => {
    const { loadHourly, preloadStockInputs } = await import("@/lib/potter/data");
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ noSource: true, lastTrade: at("2026-11-06T21:00:00Z") }), { status: 404 }));
    try {
      await expect(loadHourly("QUIET1")).rejects.toBeInstanceOf(NoSourceError);
      await expect(loadHourly("QUIET1")).rejects.toBeInstanceOf(NoSourceError);
      await preloadStockInputs(["QUIET1"]);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(reportableFailures(["QUIET1"])).toEqual([]);
    } finally { fetcher.mockRestore(); }
  });
  it("does not reuse a cached chart once its source is known to lack recent candles", async () => {
    const { loadMonthly } = await import("@/lib/potter/data");
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ chart: { result: [{ timestamp: [at("2026-12-01T05:00:00Z")], indicators: { quote: [{ open: [100], high: [102], low: [99], close: [101] }] } }] } }));
    try {
      await expect(loadMonthly("QUIET_CACHE")).resolves.toHaveLength(1);
      markNoSource("QUIET_CACHE", at("2026-11-06T21:00:00Z"));
      await expect(loadMonthly("QUIET_CACHE")).rejects.toBeInstanceOf(NoSourceError);
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally { fetcher.mockRestore(); }
  });
  it("skips confirmed missing candles quietly while retaining temporary failures", () => {
    markNoSource("ROKU", at("2026-11-06T21:00:00Z"));
    expect(reportableFailures(["ROKU", "AI"])).toEqual(["AI"]);
    expect(reportableFailures(["ROKU"])).toEqual([]);
    expect(feedNotice(["ROKU"], [])).toBe("");
    expect(feedNotice(["ROKU", "AI"], ["XYZ (Dec 24)"])).toBe("Prices unavailable right now: AI · Older prices: XYZ (Dec 24)");
    expect(feedNotice([], [])).toBe("");
  });
  it("lists tickers whose newest price is from an earlier day than the rest", () => {
    expect(staleSymbols([["A", at("2026-12-29T20:00:00Z")], ["B", at("2026-12-24T20:00:00Z")], ["C", at("2026-12-29T15:00:00Z")]])).toEqual(["B (Dec 24)"]);
  });
});

describe("monthly feed snapshot row", () => {
  const feed = () => ({ chart: { result: [{ meta: { symbol: "AI" }, timestamp: [at("2026-11-01T04:00:00Z"), at("2026-12-01T05:00:00Z"), at("2026-12-29T21:00:02Z")],
    indicators: { quote: [{ open: [5, 4.9, 4.76], high: [5.4, 5.2, 4.925], low: [4.6, 4.5, 4.78], close: [4.9, 4.84, 4.84] }], adjclose: [{ adjclose: [4.9, 4.84, 4.84] }] } }] } });
  it("is why the feed failed validation, and is dropped without touching the month's real candle", () => {
    expect(auditYahooCandles(feed(), "AI", at("2026-12-30T05:00:00Z")).issues).toContain("invalid OHLC bounds");
    const fixed = dropSnapshotRow(feed(), "1mo"), r = fixed.chart.result[0]!;
    expect(r.timestamp).toHaveLength(2);
    expect(r.indicators.quote[0]!.low).toEqual([4.6, 4.5]);
    expect(r.indicators.adjclose[0]!.adjclose).toEqual([4.9, 4.84]);
    expect(auditYahooCandles(fixed, "AI", at("2026-12-30T05:00:00Z")).issues).toEqual([]);
  });
  it("leaves intraday feeds and separate months alone", () => {
    expect(dropSnapshotRow(feed(), "5m").chart.result[0]!.timestamp).toHaveLength(3);
    const two = feed(); two.chart.result[0]!.timestamp.pop();
    expect(dropSnapshotRow(two, "1mo").chart.result[0]!.timestamp).toHaveLength(2);
  });
});
