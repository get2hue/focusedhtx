import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/elly/config";
import { analyze, type EBar } from "@/lib/elly/engine";

const at = (value: string) => Date.parse(value) / 1000;
const bar = (t: number, c: number): EBar => ({ t, o: c, h: c + 0.1, l: c - 0.1, c, v: 1000 });

describe("EllyD market hours", () => {
  it("never takes an after-hours print (an earnings move after the bell) as the price", () => {
    // 8 Dec 2026: 09:30–16:00 ET is 14:30–21:00 UTC.
    const open = at("2026-12-08T14:30:00Z");
    const session = Array.from({ length: 78 }, (_, i) => bar(open + i * 300, 100 + i * 0.01));
    const close = session[session.length - 1]!;
    const after = [bar(at("2026-12-08T21:30:00Z"), 130), bar(at("2026-12-08T23:00:00Z"), 131)];
    const daily = [bar(at("2026-12-07T14:30:00Z"), 99)];
    const regular = analyze({ symbol: "ER", fiveMin: session, daily, settings: DEFAULT_SETTINGS });
    const withAfter = analyze({ symbol: "ER", fiveMin: [...session, ...after], daily, settings: DEFAULT_SETTINGS });
    expect(withAfter.price).toBe(close.c);
    expect(withAfter.updated).toBe(close.t);
    expect(withAfter.ema8).toBe(regular.ema8);
    expect(withAfter.state).toBe(regular.state);
  });
});
