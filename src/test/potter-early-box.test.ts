import { describe, expect, it } from "vitest";
import { analyzeTf, latestConsolidation, type TfBar } from "@/lib/potter/engine";
import { POTTER_CONFIG } from "@/lib/potter/config";

// Clear down move, then a consolidation with only one top bounce.
function fresh(): TfBar[] {
  const prices = [...Array<number>(30).fill(120), 119, 114, 109, 104, 100, 100.4, 100.8, 100.2, 100.6, 100.1, 100.3, 100.5];
  return prices.map((c, i) => {
    const o = prices[i - 1] ?? c;
    return { t: i * 900, end: (i + 1) * 900, o, c, h: Math.max(o, c) + 0.05, l: Math.min(o, c) - 0.05 };
  });
}

describe("Potter early short-timeframe boxes", () => {
  it.each(["15m", "30m", "45m"] as const)("lists %s before two bounces, labels it unproven, and waits for confirmation", (tf) => {
    const a = analyzeTf("TEST", tf, fresh(), 103.8);
    expect(a.state).toBe("BOX");
    expect(a.box!.topTouches).toBe(1);
    expect(a.box!.impulse?.dir).toBe(-1);
    expect(a.signal?.status).toBe("WATCH");
    expect(a.signal?.flags).toContain("Early box — unproven walls (1 top / 3 floor bounces)");
    expect(a.signal?.firedAt).toBeNull();
  });
  it.each(["1H", "2H", "4H", "24H", "W", "M"] as const)("keeps two bounces per wall on %s", (tf) => {
    expect(latestConsolidation(fresh(), POTTER_CONFIG, tf)?.kind).toBe("RANGE");
  });
  it("still requires the consolidation duration after the clear move", () => {
    expect(latestConsolidation(fresh().slice(0, 36), POTTER_CONFIG, "15m")).toBeNull();
  });
  it("does not turn a flat market into an early box", () => {
    const bars = fresh().map((b) => ({ ...b, o: 100, h: 100.1, l: 99.9, c: 100 }));
    expect(latestConsolidation(bars, POTTER_CONFIG, "15m")).toBeNull();
  });
  it("does not list an early setup after its space is filled", () => {
    const bars = fresh();
    const box = latestConsolidation(bars, POTTER_CONFIG, "15m")!;
    box.impulse = { ...box.impulse!, filled: 1 };
    expect(analyzeTf("TEST", "15m", bars, 103.8, POTTER_CONFIG, { box, structures: [box] }).signal).toBeNull();
  });
});