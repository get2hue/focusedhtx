import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { auditYahooCandles, compareYahooCandles, marketHistoryTtl } from "@/lib/market-data-check";
import { verifiedYahooChart } from "@/lib/verified-yahoo.server";
import { vi } from "vitest";

const time = Date.UTC(2026, 11, 18, 16, 0) / 1000;
// Verification freshness reads the clock: keep these historical candle fixtures at their own time.
beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(time * 1000); });
afterEach(() => { vi.restoreAllMocks(); });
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
it("fresh Focused checks compare every closed candle, including older mismatches and missing newest bars", () => {
  const session = Array.from({ length: 100 }, (_, i) => ({ ...bars[0]!, t: time - (101 - i) * 60 }));
  const wrong = session.map((b, i) => i === 0 ? { ...b, h: 107 } : b);
  expect(compareYahooCandles(session, session, "1m", time, true)).toEqual({ compared: 100, issues: [] });
  expect(compareYahooCandles(session, wrong, "1m", time, true).issues).toContain("closed candle differs from second feed");
  expect(compareYahooCandles(session, session.slice(0, -1), "1m", time, true).issues).toContain("closed candle missing from second feed");
  expect(compareYahooCandles(session.slice(0, -1), session, "1m", time, true).issues).toContain("closed candle missing from first feed");
});
it("fresh pulls report full-history verification and reject an older mismatch", async () => {
  const session = Array.from({ length: 100 }, (_, i) => ({ ...bars[0]!, t: time - (101 - i) * 60 }));
  const f = vi.fn().mockImplementation(async () => Response.json(chart(session))); vi.stubGlobal("fetch", f);
  try {
    const r = await verifiedYahooChart("SPY", "range=1d&interval=1m", "1m", true);
    expect(r.verification.compared).toBe(100);
    expect(r.verification.method).toContain("all available");
  } finally { vi.unstubAllGlobals(); }
  const wrong = session.map((b, i) => i === 0 ? { ...b, h: 107 } : b);
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (u: unknown) => Response.json(chart(String(u).includes("query1") ? session : wrong))));
  try { await expect(verifiedYahooChart("SPY", "range=1d&interval=1m", "1m", true)).rejects.toThrow("disagree"); }
  finally { vi.unstubAllGlobals(); }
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
it("self-heal: a disagreement or a missing second copy is downloaded again, and still refused when it stays wrong", async () => {
  const wrong = () => Response.json(chart([{ ...bars[0]!, h: 107 }, bars[1]!]));
  // The copies disagree, then agree on the second download: repaired, with real candles only.
  const f = vi.fn().mockResolvedValueOnce(Response.json(chart())).mockResolvedValueOnce(wrong()).mockImplementation(async () => Response.json(chart())); vi.stubGlobal("fetch", f);
  try {
    const r = await verifiedYahooChart("SPY", "range=5d&interval=5m", "5m");
    expect(f).toHaveBeenCalledTimes(4);
    expect(r.verification).toMatchObject({ status: "matched", healed: true });
    expect(auditYahooCandles(r.json, "SPY", time).bars).toEqual(bars);
  } finally { vi.unstubAllGlobals(); }
  // They keep disagreeing: no candles are served.
  const still = vi.fn().mockImplementation(async (u: unknown) => String(u).includes("query1") ? Response.json(chart()) : wrong()); vi.stubGlobal("fetch", still);
  try { await expect(verifiedYahooChart("SPY", "range=5d&interval=5m", "5m")).rejects.toThrow("disagree"); expect(still).toHaveBeenCalledTimes(4); } finally { vi.unstubAllGlobals(); }
  // The second host is down, then answers: repaired to a confirmed match.
  const back = vi.fn().mockResolvedValueOnce(Response.json(chart())).mockRejectedValueOnce(new Error("Unavailable")).mockImplementation(async () => Response.json(chart())); vi.stubGlobal("fetch", back);
  try { expect((await verifiedYahooChart("SPY", "range=5d&interval=5m", "5m")).verification).toMatchObject({ status: "matched", healed: true }); } finally { vi.unstubAllGlobals(); }
  // It stays down: the single copy is served and labelled honestly, never called repaired.
  const single = vi.fn().mockImplementation(async (u: unknown) => { if (String(u).includes("query2")) throw new Error("Unavailable"); return Response.json(chart()); }); vi.stubGlobal("fetch", single);
  try { const r = await verifiedYahooChart("SPY", "range=5d&interval=5m", "5m"); expect(r.verification.status).toBe("single-source"); expect("healed" in r.verification).toBe(false); } finally { vi.unstubAllGlobals(); }
});

describe("a forming row that contradicts itself", () => {
  const now = Date.UTC(2026, 11, 31, 20, 0) / 1000, today = Date.UTC(2026, 11, 31, 14, 30) / 1000, day = 86400;
  const feed = (lastOpen: number, times = [today - 2 * day, today - day, today]) => ({ chart: { result: [{ meta: { symbol: "XOM" }, timestamp: times, indicators: { quote: [{ open: [162, 162.4, lastOpen], high: [163.6, 162.6, 163.46], low: [161.9, 161.3, 162.01], close: [162.8, 161.8, 162.97] }] } }] } });
  it("omits today's unfinished daily row opening above its high, keeping the finished days", () => {
    const audit = auditYahooCandles(feed(163.59), "XOM", now, "1d");
    expect(audit.issues).toEqual([]);
    expect(audit.bars.map((b) => b.t)).toEqual([today - 2 * day, today - day]);
  });
  it("still rejects the same fault on a finished day, and without an interval", () => {
    expect(auditYahooCandles(feed(163.59), "XOM", now + day, "1d").issues).toContain("invalid OHLC bounds");
    expect(auditYahooCandles(feed(163.59), "XOM", now).issues).toContain("invalid OHLC bounds");
  });
});
