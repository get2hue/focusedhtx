import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoSourceAtYahoo, verifiedYahooChart } from "@/lib/verified-yahoo.server";

const now = Date.parse("2026-12-31T05:00:00Z") / 1000;
const feed = (priceTime: number | null, candleTime?: number) => ({ chart: { result: [{
  meta: { symbol: "TEST", ...(priceTime == null ? {} : { regularMarketTime: priceTime }) },
  timestamp: [candleTime ?? now - 3600],
  indicators: { quote: [{ open: [candleTime == null ? null : 10], high: [candleTime == null ? null : 12], low: [candleTime == null ? null : 9], close: [candleTime == null ? null : 11] }] },
}] } });

describe("Yahoo unavailable history versus an active ticker", () => {
  beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(now * 1000); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it("keeps empty candles retryable when the source price is recent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(feed(now - 3600))));
    await expect(verifiedYahooChart("TEST", "range=1y&interval=1h", "1h")).rejects.not.toBeInstanceOf(NoSourceAtYahoo);
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it("does not classify missing candles and missing metadata as a stopped ticker", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(feed(null))));
    await expect(verifiedYahooChart("TEST", "range=1y&interval=1h", "1h")).rejects.not.toBeInstanceOf(NoSourceAtYahoo);
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it("excludes history when both replies only have an old source price", async () => {
    const old = now - 30 * 86400;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(feed(old))));
    await expect(verifiedYahooChart("TEST", "range=1y&interval=1h", "1h")).rejects.toMatchObject({ noSource: true, lastTrade: old });
  });
  it("does not disable a ticker whose history is old but source price is recent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(feed(now - 3600, now - 30 * 86400))));
    await expect(verifiedYahooChart("TEST", "range=1y&interval=1h", "1h")).rejects.not.toBeInstanceOf(NoSourceAtYahoo);
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it("repairs an empty first attempt with newly downloaded real candles", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(++calls <= 2 ? feed(now - 3600) : feed(now - 3600, now - 3600))));
    const result = await verifiedYahooChart("TEST", "range=1y&interval=1h", "1h");
    expect(result.verification.healed).toBe(true);
    expect(result.verification.latest).toBe(now - 3600);
  });
});
