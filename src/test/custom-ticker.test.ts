import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { customMarketSymbol } from "@/lib/market-symbol";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*CUSTOM_TICKER_START*/")[1]?.split("/*CUSTOM_TICKER_END*/")[0] ?? "";
const { normalizeTicker, normalizeWatchlist } = new Function(`const CORE_SYMBOLS = ['SPY','QQQ','IWM']; ${source}; return { normalizeTicker, normalizeWatchlist };`)() as {
  normalizeTicker: (raw: string) => string | null;
  normalizeWatchlist: (list: string[]) => string[];
};

describe("custom Focus tickers", () => {
  it("accepts custom tickers beyond built-in lists, including share classes", () => {
    for (const symbol of ["DELL", "BRK-B", "VTI"]) {
      expect(normalizeTicker(` ${symbol.toLowerCase()} `)).toBe(symbol);
      expect(customMarketSymbol.safeParse(symbol).success).toBe(true);
    }
  });
  it("rejects URLs and malformed ticker input in both browser and price route", () => {
    for (const symbol of ["https://example.com", "../SPY", "A<script>", "", "ABCDEFGHIJKLMNO"]) {
      expect(normalizeTicker(symbol)).toBeNull();
      expect(customMarketSymbol.safeParse(symbol).success).toBe(false);
    }
  });
  it("keeps custom watchlist symbols unique without forcing core tickers back in", () => {
    expect(normalizeWatchlist(["vti", "VTI", "brk-b"])).toEqual(["VTI", "BRK-B"]);
    expect(normalizeWatchlist([])).toEqual([]);
  });
});