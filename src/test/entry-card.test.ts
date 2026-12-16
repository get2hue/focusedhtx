import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*ENTRY_CARD_START*/")[1]?.split("/*ENTRY_CARD_END*/")[0] ?? "";
type Entry = { dir: string; status: string; entryTs: number; entryPrice: number; entryLabel: string; targetPrice: number; riskPrice: number; riskLabel: string };
type Analysis = {
  entries: Entry[]; sessionClosed: boolean; curEmas: { ema13: number };
  biasClass?: string; emaState?: { state: string }; emaLadder?: string;
  pmh?: number; pml?: number; pdh?: number; pdl?: number;
  dayHigh?: number; dayLow?: number; priorClose?: number;
};
type Decision = { tone: string; kind: string; title: string; text: string; stats: { label: string; value: string; sub?: string }[] };
type MarketContext = {
  bias: string; biasClass: string; trend: string; trendValue: string; stretchPct: number | null; stretchWord: string;
  location: string; rangePct: number | null; rangeWord: string; rangeWidth: number | null; ladder: string;
};
const { deriveDecision, marketContext } = new Function("fmtPrice", `${source}; return { deriveDecision, marketContext };`)((n: number) => n.toFixed(2)) as {
  deriveDecision: (a: Analysis) => Decision;
  marketContext: (a: Analysis, refPrice: number) => MarketContext;
};
const entry: Entry = { dir: "LONG", status: "OPEN", entryTs: 100, entryPrice: 734.59, entryLabel: "13:08", targetPrice: 740, riskPrice: 733, riskLabel: "13:10" };
const analysis = (entries: Entry[], sessionClosed = false): Analysis => ({ entries, sessionClosed, curEmas: { ema13: 734 } });

describe("single-direction entry card", () => {
  it("uses long tone and only the long entry's prices", () => {
    const result = deriveDecision(analysis([entry]));
    expect(result.tone).toBe("long");
    expect(result.stats.map((s) => s.value)).toEqual(["734.59", "740.00", "734.00"]);
  });
  it("uses short tone for a short entry", () => {
    expect(deriveDecision(analysis([{ ...entry, dir: "SHORT" }])).tone).toBe("short");
  });
  it("keeps a failed long entry green with its exit price, including after close", () => {
    const result = deriveDecision(analysis([{ ...entry, status: "INVALIDATED" }], true));
    expect(result.tone).toBe("long");
    expect(result.kind).toBe("failed");
    expect(result.stats.map((s) => s.value)).toEqual(["734.59", "733.00"]);
  });
  it("calls an exit a failure only when it lost money", () => {
    // Long in at 734.59: out at 733.00 is a loss, at 736.50 a gain, at 734.70 (within 0.05%) break-even.
    const out = (riskPrice: number, dir = "LONG") => deriveDecision(analysis([{ ...entry, dir, status: "INVALIDATED", riskPrice }]));
    expect([out(733).kind, out(733).title]).toEqual(["failed", "Long failed — out"]);
    expect([out(736.5).kind, out(736.5).title]).toEqual(["gain", "Long out with a gain"]);
    expect([out(734.7).kind, out(734.7).title]).toEqual(["flat", "Long out at break-even"]);
    expect(out(733, "SHORT").title).toBe("Short out with a gain");
    expect(out(736.5, "SHORT").title).toBe("Short failed — out");
  });
  it("says how far the target is", () => {
    expect(deriveDecision(analysis([entry])).stats[1]).toMatchObject({ label: "Target", value: "740.00", sub: "0.74% away" });
  });
  it("shows no directional prices when there is no entry", () => {
    expect(deriveDecision(analysis([])).stats).toEqual([]);
    expect(deriveDecision(analysis([], true)).stats).toEqual([]);
  });
});

describe("market context panel", () => {
  it("reads bullish EMA alignment, price stretch, level location and day-range position", () => {
    const a = analysis([]);
    Object.assign(a, {
      biasClass: "bull", emaState: { state: "BULLISH_FANNING" }, emaLadder: "MORE BULLISH",
      curEmas: { ema13: 250 }, pmh: 250, pml: 245, pdh: 260, pdl: 240,
      dayHigh: 260, dayLow: 240, priorClose: 250,
    });
    expect(marketContext(a, 255)).toMatchObject({
      bias: "BULLISH", trend: "13 > 48 > 200", trendValue: "Bullish fan",
      stretchWord: "Above 13 EMA · +2.00%", location: "Above PMH",
      rangePct: 75, rangeWord: "Mid-range", rangeWidth: 8,
    });
  });
  it("recognises a bearish price below the premarket low and near the day's low", () => {
    const a = analysis([]);
    Object.assign(a, {
      biasClass: "bear", emaState: { state: "BEARISH_FANNING" }, curEmas: { ema13: 250 },
      pmh: 255, pml: 250, pdh: 260, pdl: 245, dayHigh: 260, dayLow: 240, priorClose: 250,
    });
    expect(marketContext(a, 242)).toMatchObject({
      bias: "BEARISH", trend: "13 < 48 < 200", stretchWord: "Below 13 EMA · −3.20%",
      location: "Below PML · Below PDL", rangePct: 10, rangeWord: "Near day low",
    });
  });
  it("uses a mixed read inside the premarket range without inventing missing values", () => {
    const a = analysis([]);
    Object.assign(a, { biasClass: "chop", emaState: { state: "MIXED" }, curEmas: { ema13: 250 }, pmh: 255, pml: 245 });
    expect(marketContext(a, 250)).toMatchObject({ bias: "CHOP", trend: "EMAs mixed", location: "Inside PM range", rangePct: null, rangeWord: "Unavailable" });
  });
});
