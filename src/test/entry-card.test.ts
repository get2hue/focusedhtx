import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*ENTRY_CARD_START*/")[1]?.split("/*ENTRY_CARD_END*/")[0] ?? "";
type Entry = { dir: string; status: string; entryTs: number; entryPrice: number; entryLabel: string; targetPrice: number; riskPrice: number; riskLabel: string };
type Analysis = { entries: Entry[]; sessionClosed: boolean; curEmas: { ema13: number } };
type Decision = { tone: string; kind: string; title: string; text: string; stats: { label: string; value: string; sub?: string }[]; folded?: { title: string; text: string } | null };
const deriveDecision = new Function("fmtPrice", `${source}; return deriveDecision;`)((n: number) => n.toFixed(2)) as (a: Analysis) => Decision;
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
  it("puts the current action first on a folded closed trade", () => {
    const shortGain = deriveDecision(analysis([{ ...entry, dir: "SHORT", status: "INVALIDATED", riskPrice: 733 }]));
    expect(shortGain.folded).toEqual({
      title: "No open trade",
      text: "Last short: gain, +$1.59 · Wait for a new 15m break + pullback.",
    });
    const target = deriveDecision(analysis([{ ...entry, status: "AT TARGET" }]));
    expect(target.folded).toEqual({
      title: "No open trade",
      text: "Last long: target hit, +$5.41 · Wait for a new 15m break + pullback.",
    });
  });
  it("keeps live and never-entered cards out of the closed-trade summary", () => {
    expect(deriveDecision(analysis([entry])).folded).toBeNull();
    expect(deriveDecision(analysis([])).folded).toBeUndefined();
  });
  it("shows no directional prices when there is no entry", () => {
    expect(deriveDecision(analysis([])).stats).toEqual([]);
    expect(deriveDecision(analysis([], true)).stats).toEqual([]);
  });
});