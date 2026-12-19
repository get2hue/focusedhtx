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
  it("starts Focused on 30-second checks and bypasses cached price replies", () => {
    expect(html).toContain("liveSec: 30,");
    const restore = html.split("// Only whole multiples of a 15-minute candle are allowed, so every pull lands on a candle close.")[1]?.split("/*CUSTOM_TICKER_START*/")[0];
    if (!restore) throw new Error("Focused refresh restore missing");
    new Function("settings", "MIN_REFRESH_SEC", `${restore}; if(settings.liveSec !== 30) throw Error('not live');`)({ liveSec: 60, refreshSec: 900 }, 900);
    expect(html).toContain('r.url.includes("/api/public/yahoo?") ? { ...r, url: `${r.url}&fresh=1` } : r');
  });
  it("zooms 2 and 5 minute charts into recent action with readable spacing", () => {
    expect(t2FollowSpan("2m", 1044)).toBe(119);
    expect(t2FollowSpan("5m", 1044)).toBe(47);
    expect(t2FollowSpan("2m", 420)).toBe(92);
    expect(t2FollowView({ startIndex: 0, endIndex: 194 }, 119)).toEqual({ startIndex: 75, endIndex: 194 });
  });
  it("keeps zoom constant as new candles arrive, including throughout the session", () => {
    const span = t2FollowSpan("2m", 1044);
    for (const endIndex of [120, 150, 180, 194]) {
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
    expect(t2FollowSpan("3m", 1044)).toBe(79);
  });
});
