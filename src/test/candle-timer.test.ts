import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard is one standalone HTML file, so the rule is read straight out of it.
const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*15M_TIMER_START*/")[1]?.split("/*15M_TIMER_END*/")[0] ?? "";
const { secondsTo15mClose, candleCloseSoon, secondsToNextRefresh, lastRefreshSlot } = new Function(
  `${source}; return { secondsTo15mClose, candleCloseSoon, secondsToNextRefresh, lastRefreshSlot };`,
)() as {
  secondsTo15mClose: (minOfDay: number, second: number) => number | null;
  candleCloseSoon: (left: number | null) => boolean;
  secondsToNextRefresh: (nowMs: number, refreshSec: number) => number;
  lastRefreshSlot: (nowMs: number, refreshSec: number) => number;
};

describe("15-minute candle countdown", () => {
  it("counts down to the next quarter-hour close", () => {
    expect(secondsTo15mClose(9 * 60 + 30, 0)).toBe(900); // 09:30:00 -> closes 09:45
    expect(secondsTo15mClose(14 * 60 + 37, 20)).toBe(7 * 60 + 40); // 14:37:20 -> closes 14:45
    expect(secondsTo15mClose(15 * 60 + 59, 59)).toBe(1); // last second of the session
  });

  it("shows nothing outside the regular session", () => {
    expect(secondsTo15mClose(9 * 60 + 29, 59)).toBeNull();
    expect(secondsTo15mClose(16 * 60, 0)).toBeNull();
  });

  it("turns the countdown pill red at exactly 30 seconds, not before", () => {
    expect(candleCloseSoon(31)).toBe(false);
    expect(candleCloseSoon(30)).toBe(true);
    expect(candleCloseSoon(0)).toBe(true);
    expect(candleCloseSoon(null)).toBe(false);
  });

  it("clears the red warning when the next 15-minute countdown begins", () => {
    const nextCountdown = secondsTo15mClose(12 * 60 + 45, 0);
    expect(nextCountdown).toBe(900);
    expect(candleCloseSoon(nextCountdown)).toBe(false);
  });
});

describe("price refresh follows the 15-minute candle close", () => {
  const at = (hms: string) => Date.parse(`2026-12-01T${hms}Z`);
  const LAG = 8; // seconds after the close, so the closed candle is in the feed

  it("schedules the next pull just after the next quarter-hour close", () => {
    expect(secondsToNextRefresh(at("14:40:00"), 900)).toBe(5 * 60 + LAG); // -> 14:45:08
    expect(secondsToNextRefresh(at("14:44:59"), 900)).toBe(1 + LAG);
    expect(secondsToNextRefresh(at("14:45:08"), 900)).toBe(900); // just pulled -> 15:00:08
  });

  it("keeps longer intervals on candle closes too", () => {
    expect(secondsToNextRefresh(at("14:40:00"), 1800)).toBe(20 * 60 + LAG); // -> 15:00:08
    expect(secondsToNextRefresh(at("14:40:00"), 3600)).toBe(20 * 60 + LAG);
  });

  it("pulls the charts on screen just after every minute", () => {
    expect(secondsToNextRefresh(at("14:40:00"), 60)).toBe(LAG); // -> 14:40:08
    expect(secondsToNextRefresh(at("14:40:08"), 60)).toBe(60); // -> 14:41:08
    expect(secondsToNextRefresh(at("14:40:30"), 60)).toBe(38);
  });

  it("treats prices pulled before the last close as due", () => {
    expect(lastRefreshSlot(at("14:50:00"), 900)).toBe(at("14:45:08"));
    expect(lastRefreshSlot(at("14:45:03"), 900)).toBe(at("14:30:08"));
  });
});
