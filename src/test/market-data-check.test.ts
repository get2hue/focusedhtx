import { expect, it } from "vitest";
import { auditYahooCandles, compareYahooCandles, marketHistoryTtl } from "@/lib/market-data-check";
import { verifiedYahooChart } from "@/lib/verified-yahoo.server";
import { vi } from "vitest";

const time = Date.UTC(2026, 11, 18, 16, 0) / 1000;
const bars = [{ t: time - 1200, o: 100, h: 102, l: 99, c: 101 }, { t: time - 300, o: 101, h: 103, l: 100, c: 102 }];
function chart(input = bars) { return { chart: { result: [{ meta: { symbol: "SPY" }, timestamp: input.map(b => b.t), indicators: { quote: [{ open: input.map(b => b.o), high: input.map(b => b.h), low: input.map(b => b.l), close: input.map(b => b.c) }] } }] } }; }
it("validates symbol, positive OHLC, bounds and increasing timestamps without altering prices", () => {
  expect(auditYahooCandles(chart(), "SPY", time).bars).toEqual(bars);
  expect(auditYahooCandles(chart(), "QQQ", time).issues).toContain("wrong symbol");
  expect(auditYahooCandles(chart([{ ...bars[0]!, h: 98 }]), "SPY", time).issues).toContain("invalid OHLC bounds");
  expect(auditYahooCandles(chart([{ ...bars[0]!, c: NaN }]), "SPY", time).issues).toContain("invalid candle price");
  expect(auditYahooCandles(chart([bars[1]!, bars[0]!]), "SPY", time).issues).toContain("invalid candle time");
});
it("compares closed candles but never freezes the forming candle", () => {
  expect(compareYahooCandles(bars, [{ ...bars[0]! }, { ...bars[1]!, c: 102.5 }], "5m", time).issues).toEqual([]);
  expect(compareYahooCandles(bars, [{ ...bars[0]!, h: 105 }, bars[1]!], "5m", time).issues).toContain("closed candle differs from second feed");
});
it("uses the common window when the second response is slightly older", () => {
  expect(compareYahooCandles(bars, [bars[0]!], "5m", time + 600)).toEqual({ compared: 1, issues: [] });
});
it("keeps current daily, weekly and monthly candles out of closed comparison", () => {
  for (const interval of ["1d", "1wk", "1mo"]) expect(compareYahooCandles(bars, [{ ...bars[0]!, c: 100 }, bars[1]!], interval, time).compared).toBe(0);
});
it("uses one-minute cache lifetimes while prices trade and ten minutes after close", () => {
  expect(marketHistoryTtl(time)).toBe(60_000);
  expect(marketHistoryTtl(Date.UTC(2026, 11, 19, 1) / 1000)).toBe(600_000);
});
it("fetches separate copies and reports a match, not an independent-provider claim", async () => {
  const f = vi.fn().mockImplementation(async () => Response.json(chart())); vi.stubGlobal("fetch", f);
  try {
    const r = await verifiedYahooChart("SPY", "range=5d&interval=5m", "5m");
    expect(f).toHaveBeenCalledTimes(2); expect(r.verification.status).toBe("matched");
    expect(String(f.mock.calls[0]?.[0])).toContain("query1.finance.yahoo.com");
    expect(String(f.mock.calls[1]?.[0])).toContain("query2.finance.yahoo.com");
  } finally { vi.unstubAllGlobals(); }
});
it("rejects disagreements and labels single-copy fallback honestly", async () => {
  const f = vi.fn().mockResolvedValueOnce(Response.json(chart())).mockResolvedValueOnce(Response.json(chart([{ ...bars[0]!, h: 107 }, bars[1]!]))); vi.stubGlobal("fetch", f);
  try { await expect(verifiedYahooChart("SPY", "range=5d&interval=5m", "5m")).rejects.toThrow("disagree"); } finally { vi.unstubAllGlobals(); }
  const single = vi.fn().mockResolvedValueOnce(Response.json(chart())).mockRejectedValueOnce(new Error("Unavailable")); vi.stubGlobal("fetch", single);
  try { expect((await verifiedYahooChart("SPY", "range=5d&interval=5m", "5m")).verification.status).toBe("single-source"); } finally { vi.unstubAllGlobals(); }
});