import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*T2_SCOPE_START*/")[1]?.split("/*T2_SCOPE_END*/")[0];
if (!source) throw new Error("Focused T2 scope missing");
const { t2Allowed, t2ComparisonVisible, t2Timeframes, t2InverseDefault, t2ResetVisible, t2FastChoices, t2FastOf, t2WideDefault, t2SlotShown, t2ReplaceDefault, t2ToClose } = new Function(`${source}; return { t2Allowed, t2ComparisonVisible, t2Timeframes, t2InverseDefault, t2ResetVisible, t2FastChoices, t2FastOf, t2WideDefault, t2SlotShown, t2ReplaceDefault, t2ToClose };`)() as {
  t2ReplaceDefault: () => boolean;
  t2ToClose: (open: string[], sym: string, replace: boolean) => string[];
  t2ComparisonVisible: (view: string, symbols: string[], sym: string) => boolean;
  t2FastChoices: () => string[];
  t2FastOf: (saved: unknown) => string;
  t2WideDefault: () => boolean;
  t2SlotShown: (tf: string, wide: boolean) => boolean;
  t2Allowed: (view: string) => boolean;
  t2Timeframes: () => string[];
  t2InverseDefault: () => boolean;
  t2ResetVisible: (zoomOn: boolean) => boolean;
};
describe("Focused T2 comparison", () => {
  it("replaces the open comparison by default and stacks when the toggle is off", () => {
    expect(t2ReplaceDefault()).toBe(true);
    expect(t2ToClose(["SPY"], "QQQ", true)).toEqual(["SPY"]);
    expect(t2ToClose(["SPY", "IWM"], "QQQ", true)).toEqual(["SPY", "IWM"]);
    expect(t2ToClose(["SPY"], "QQQ", false)).toEqual([]);
    expect(t2ToClose(["SPY"], "SPY", true)).toEqual([]);
  });
  it("keeps every added Focus ticker's comparison visible, not just the selected ticker", () => {
    for (const sym of ["SPY", "QQQ", "AMD"]) expect(t2ComparisonVisible("focus", ["SPY", "QQQ", "AMD"], sym)).toBe(true);
    expect(t2ComparisonVisible("focus", ["SPY"], "AMD")).toBe(false);
    expect(t2ComparisonVisible("focus", [], "SPY")).toBe(false);
    expect(t2ComparisonVisible("all", ["AMD"], "AMD")).toBe(false);
  });
  it("is available in Focus, 3 and Mag 7", () => {
    expect(t2Allowed("focus")).toBe(true);
    expect(t2Allowed("grid")).toBe(true);
    expect(t2Allowed("mag7")).toBe(true);
    expect(t2ComparisonVisible("mag7", ["AAPL", "MSFT"], "MSFT")).toBe(true);
    expect(t2ToClose(["AAPL"], "MSFT", true)).toEqual(["AAPL"]);
    expect(t2ToClose(["AAPL"], "MSFT", false)).toEqual([]);
    for (const view of ["all", "etf", "foelydpot"]) expect(t2Allowed(view)).toBe(false);
  });
  it("uses the ticker's 2, 5 and 15 minute Focused series", () => {
    expect(t2Timeframes()).toEqual(["2m", "5m", "15m"]);
  });
  it("starts with inverse copies off", () => {
    expect(t2InverseDefault()).toBe(false);
  });
  it("shows Reset only after zoom is unlocked", () => {
    expect(t2ResetVisible(false)).toBe(false);
    expect(t2ResetVisible(true)).toBe(true);
  });
  it("offers 2 and 3 minute candles on the first chart, 2 minute unless 3 was picked", () => {
    expect(t2FastChoices()).toContain("2m");
    expect(t2FastChoices()).toContain("1440m");
    expect(t2FastOf(undefined)).toBe("2m");
    expect(t2FastOf("3m")).toBe("3m");
    expect(t2FastOf("5m")).toBe("5m");
  });
  it("starts with the three charts on one line; wide is a choice", () => {
    expect(t2WideDefault()).toBe(false);
  });
  it("shows the 15 minute chart only in wide", () => {
    expect(["2m", "3m", "5m", "15m"].filter(tf => t2SlotShown(tf, false))).toEqual(["2m", "3m", "5m"]);
    expect(t2SlotShown("15m", true)).toBe(true);
  });
});

const { t2SlowChoices, t2SlowOf } = new Function(`${source}; return { t2SlowChoices, t2SlowOf };`)() as { t2SlowChoices: () => string[]; t2SlowOf: (saved: unknown) => string };
describe("Focused T2 second chart", () => {
  it("offers 5, 10 and 15 minute candles, keeps 5 as the default, and restores valid saved choices", () => {
    expect(t2SlowChoices()).toEqual(["2m", "3m", "5m", "10m", "15m", "30m", "45m", "60m", "120m", "240m", "1440m"]);
    expect(t2SlowOf(undefined)).toBe("5m");
    expect(t2SlowOf("10m")).toBe("10m");
    expect(t2SlowOf("15m")).toBe("15m");
    expect(t2SlowOf("2m")).toBe("2m");
  });
});

const more = new Function(`${source}; return { t2Favorites, t2ToggleFavorite, t2MenuOrder, t2Aggregate };`)() as { t2Favorites: (a: unknown) => string[]; t2ToggleFavorite: (a: unknown, tf: string) => string[]; t2MenuOrder: (a: unknown) => string[]; t2Aggregate: (a: Record<string, unknown>[], n: number) => Record<string, unknown>[] };
it("remembers favorites without duplicates and lists them first", () => {
  expect(more.t2ToggleFavorite([], "60m")).toEqual(["60m"]);
  expect(more.t2ToggleFavorite(["60m"], "60m")).toEqual([]);
  expect(more.t2Favorites(["60m", "60m", "bad"])).toEqual(["60m"]);
  expect(more.t2MenuOrder(["240m"])[0]).toBe("240m");
});

it("builds long candles per session, with no premarket OHLC leaking into regular candles", () => {
  const f = new Function(`const formatMinOfDay = n => String(n); ${source}; return t2Aggregate;`)() as typeof more.t2Aggregate;
  const bar = (min: number, session: string, high: number) => ({ dateKey: "2026-12-30", minOfDay: min, ts: min * 60, session, open: 10, high, low: 9, close: 11, volume: 1, closed: true });
  for (const n of [30, 45, 60, 120, 240, 1440]) {
    const out = f([bar(565, "premarket", 99), bar(570, "regular", 12), bar(575, "regular", 13)], n);
    expect(out).toHaveLength(2);
    expect(out[1]?.["high"]).toBe(13);
    expect(out[1]?.["minOfDay"]).toBe(570);
    expect(out[1]?.["volume"]).toBe(2);
  }
});

it("shows the latest five trading days on hourly-and-higher T2 charts with aligned EMAs and no after-hours", () => {
  type Bar = { dateKey: string; session: string; minOfDay: number; ts: number; open: number; high: number; low: number; close: number; volume: number; closed: boolean };
  type Emas = { ema13: number[]; ema48: number[]; ema200: number[] };
  const { t2Aggregate, t2HistorySeries } = new Function(`const formatMinOfDay = n => String(n); ${source}; return { t2Aggregate, t2HistorySeries };`)() as {
    t2Aggregate: (bars: Bar[], n: number) => Bar[];
    t2HistorySeries: (bars: Bar[], emas: Emas, day: string, pre: boolean) => { candles: Bar[]; emas: Emas; defaultStart: number; defaultEnd: number };
  };
  const dates = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28", "2026-12-29", "2026-12-30"];
  const bars = dates.flatMap((dateKey, day) => ["premarket", "regular", "afterhours"].map((session, i) => ({ dateKey, session, minOfDay: [540, 570, 960][i] ?? 570, ts: day * 86400 + i * 3600, open: 10, high: 12, low: 9, close: 11, volume: 1, closed: true })));
  for (const minutes of [60, 120, 240, 1440]) {
    const candles = t2Aggregate(bars, minutes);
    const values = candles.map((_, i) => i);
    const emas = { ema13: values, ema48: values, ema200: values };
    const result = t2HistorySeries(candles, emas, "2026-12-30", false);
    expect(result.candles.map(b => b.dateKey)).toEqual(dates.slice(-5));
    expect(result.candles.every(b => b.session === "regular")).toBe(true);
    expect(result.emas.ema13).toEqual([7, 10, 13, 16, 19]);
    expect(result.defaultStart).toBe(0);
    expect(result.defaultEnd).toBe(4);
    const pm = t2HistorySeries(candles, emas, "2026-12-30", true);
    expect(pm.candles.filter(b => b.session === "premarket").map(b => b.dateKey)).toEqual(["2026-12-30"]);
    expect(pm.candles.some(b => b.session === "afterhours")).toBe(false);
  }
  expect(html).toContain('parseInt(tf, 10) >= 60 ? t2HistorySeries');
});
