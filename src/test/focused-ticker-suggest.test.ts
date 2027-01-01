import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*TICKER_SUGGEST_START*/")[1]?.split("/*TICKER_SUGGEST_END*/")[0];
if (!source) throw new Error("Ticker suggestion helper missing");
const suggest = new Function(`${source}; return tickerSuggestions;`)() as (text: string, symbols: string[], names: Record<string, string>, exclude: string[], max?: number) => { sym: string; name: string }[];

const SYMBOLS = ["SPY", "AAPL", "AMD", "AMZN", "A", "AMAT", "MSFT", "UNH", "BRK-B"];
const NAMES = { AAPL: "Apple", AMD: "Advanced Micro Devices", AMZN: "Amazon", MSFT: "Microsoft", UNH: "UnitedHealth", A: "Agilent", AMAT: "Applied Materials" };

describe("Focused Add ticker suggestions", () => {
  it("offers tickers starting with the typed letters, the exact ticker first and shorter ones before longer", () => {
    expect(suggest("am", SYMBOLS, NAMES, []).map((r) => r.sym)).toEqual(["AMD", "AMAT", "AMZN"]);
    expect(suggest("a", SYMBOLS, NAMES, []).map((r) => r.sym)).toEqual(["A", "AMD", "AAPL", "AMAT", "AMZN"]);
    expect(suggest("a", SYMBOLS, NAMES, [], 2)).toEqual([{ sym: "A", name: "Agilent" }, { sym: "AMD", name: "Advanced Micro Devices" }]);
  });
  it("finds a company by the start of a word in its name, after the ticker matches", () => {
    expect(suggest("micro", SYMBOLS, NAMES, []).map((r) => r.sym)).toEqual(["AMD", "MSFT"]);
    expect(suggest("united", SYMBOLS, NAMES, []).map((r) => r.sym)).toEqual(["UNH"]);
  });
  it("leaves out tickers already on the watchlist and shows nothing for an empty box", () => {
    expect(suggest("am", SYMBOLS, NAMES, ["AMD"]).map((r) => r.sym)).toEqual(["AMAT", "AMZN"]);
    expect(suggest("  ", SYMBOLS, NAMES, [])).toEqual([]);
    expect(suggest("zz", SYMBOLS, NAMES, [])).toEqual([]);
  });
});
