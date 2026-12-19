import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const source = html.split("/*T2_SCOPE_START*/")[1]?.split("/*T2_SCOPE_END*/")[0];
if (!source) throw new Error("Focused T2 scope missing");
type View = { startIndex: number; endIndex: number };
const { t2FollowSpan, t2FollowView } = new Function(`${source}; return { t2FollowSpan, t2FollowView };`)() as {
  t2FollowSpan: (tf: string, width: number) => number;
  t2FollowView: (def: View, span: number) => View;
};
describe("T2 binocular close-up", () => {
  it("zooms 2 and 5 minute charts into recent action with readable spacing", () => {
    expect(t2FollowSpan("2m", 1044)).toBe(74);
    expect(t2FollowSpan("5m", 1044)).toBe(29);
    expect(t2FollowSpan("2m", 420)).toBe(52);
    expect(t2FollowView({ startIndex: 0, endIndex: 194 }, 74)).toEqual({ startIndex: 120, endIndex: 194 });
  });
  it("keeps zoom constant as new candles arrive, including throughout the session", () => {
    const span = t2FollowSpan("2m", 1044);
    for (const endIndex of [100, 120, 150, 194]) {
      const view = t2FollowView({ startIndex: 0, endIndex }, span);
      expect(view.endIndex).toBe(endIndex);
      expect(view.endIndex - view.startIndex).toBe(span);
    }
  });
  it("never plots prior-session candles and expands to the chosen close-up as the early session grows", () => {
    expect(t2FollowView({ startIndex: 0, endIndex: 12 }, 74)).toEqual({ startIndex: 0, endIndex: 12 });
    expect(t2FollowView({ startIndex: 10, endIndex: 100 }, 74)).toEqual({ startIndex: 26, endIndex: 100 });
  });
  it("supports the 3 minute switch with the same recent time window", () => {
    expect(t2FollowSpan("3m", 1044)).toBe(49);
  });
});
