import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard is one standalone HTML file, so the health-check rules are read straight out of it.
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*SELFHEAL_START*/")[1]?.split("/*SELFHEAL_END*/")[0] ?? "";

type Issue = { code: string; text: string; symbols: string[] };
type Ticker = { symbol: string; hasData: boolean; issues: number; stale: boolean; noSource: boolean; blankChart: boolean };
type Snapshot = {
  now: number; startedAt: number; hidden: boolean; paused: boolean; refreshSec: number;
  refreshInFlight: boolean; refreshStartedAt: number; lastRefreshDoneAt: number | null;
  offline: boolean; settingsBad: string[]; storageOk: boolean; scriptErrors: number; tickers: Ticker[];
};
const { HEAL_EVERY_MS, diagnoseSite, healSummary, settingsProblems } = new Function(
  `${source}; return { HEAL_EVERY_MS, diagnoseSite, healSummary, settingsProblems };`,
)() as {
  HEAL_EVERY_MS: number;
  diagnoseSite: (s: Snapshot) => Issue[];
  healSummary: (found: Issue[], remaining: Issue[]) => { state: string; short: string; text: string };
  settingsProblems: (s: Record<string, unknown>, views: string[], sorts: string[]) => string[];
};

const T0 = 1_800_000_000_000;
const ticker = (symbol: string, over: Partial<Ticker> = {}): Ticker => ({
  symbol, hasData: true, issues: 0, stale: false, noSource: false, blankChart: false, ...over,
});
const healthy = (over: Partial<Snapshot> = {}): Snapshot => ({
  now: T0, startedAt: T0 - 3_600_000, hidden: false, paused: false, refreshSec: 900,
  refreshInFlight: false, refreshStartedAt: T0 - 30_000, lastRefreshDoneAt: T0 - 20_000,
  offline: false, settingsBad: [], storageOk: true, scriptErrors: 0,
  tickers: [ticker("SPY"), ticker("QQQ"), ticker("IWM")], ...over,
});
const codes = (s: Snapshot) => diagnoseSite(s).map((i) => i.code);

describe("self-healing health check", () => {
  it("runs every 30 minutes", () => {
    expect(HEAL_EVERY_MS).toBe(30 * 60 * 1000);
  });

  it("finds nothing on a healthy dashboard", () => {
    expect(diagnoseSite(healthy())).toEqual([]);
  });

  it("flags an update that has been stuck for more than three minutes", () => {
    expect(codes(healthy({ refreshInFlight: true, refreshStartedAt: T0 - 60_000 }))).toEqual([]);
    expect(codes(healthy({ refreshInFlight: true, refreshStartedAt: T0 - 181_000 }))).toEqual(["stuck"]);
  });

  it("flags updates that stopped, but not while paused or in a hidden tab", () => {
    const quiet = { lastRefreshDoneAt: T0 - 46 * 60_000 };
    expect(codes(healthy(quiet))).toEqual(["stalled"]);
    expect(codes(healthy({ ...quiet, paused: true }))).toEqual([]);
    expect(codes(healthy({ ...quiet, hidden: true }))).toEqual([]);
  });

  it("names the tickers whose prices stopped, failed the exchange check or never loaded", () => {
    const found = diagnoseSite(healthy({
      tickers: [ticker("SPY", { stale: true }), ticker("QQQ", { issues: 1 }), ticker("IWM", { hasData: false })],
    }));
    expect(found.map((i) => [i.code, i.symbols])).toEqual([
      ["inaccurate", ["QQQ"]], ["stale", ["SPY"]], ["nodata", ["IWM"]],
    ]);
  });

  it("does not keep reporting a ticker the price source has nothing for", () => {
    expect(codes(healthy({ tickers: [ticker("ROKU", { hasData: false, noSource: true })] }))).toEqual([]);
  });

  it("flags damaged preferences, full storage, display errors and blank charts", () => {
    expect(codes(healthy({ settingsBad: ["sort"], storageOk: false, scriptErrors: 2, tickers: [ticker("SPY", { blankChart: true })] })))
      .toEqual(["settings", "storage", "errors", "blank"]);
  });

  it("spots saved preferences that make no sense", () => {
    const good = { view: "grid", sort: "break", refreshSec: 900, fanPct: 0.05, watchlist: ["SPY"], chartType: "candle", theme: "light", filters: {} };
    const views = ["focus", "grid", "mag7", "all", "etf"];
    const sorts = ["break", "gap", "change", "az"];
    expect(settingsProblems(good, views, sorts)).toEqual([]);
    expect(settingsProblems({ ...good, view: "x", refreshSec: 0, watchlist: null }, views, sorts)).toEqual(["view", "refreshSec", "watchlist"]);
  });

  it("reports all clear, fixed, or still fixing", () => {
    const stale: Issue = { code: "stale", text: "Prices stopped updating for SPY", symbols: ["SPY"] };
    const offline: Issue = { code: "offline", text: "Prices could not be reached", symbols: [] };
    expect(healSummary([], []).state).toBe("clear");
    expect(healSummary([stale, offline], [])).toMatchObject({ state: "fixed", short: "fixed 2" });
    const partly = healSummary([stale, offline], [offline]);
    expect(partly).toMatchObject({ state: "working", short: "fixing 1" });
    expect(partly.text).toContain("Found and fixed: Prices stopped updating for SPY.");
    expect(partly.text).toContain("Still fixing: Prices could not be reached");
  });
});
