import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The dashboard is one standalone HTML file, so the rule is read straight out of it.
const html = readFileSync(resolve(process.cwd(), "public/team2trading-dashboard.html"), "utf8");
const source = html.split("/*15M_TIMER_START*/")[1]?.split("/*15M_TIMER_END*/")[0] ?? "";
const secondsTo15mClose = new Function(`${source}; return secondsTo15mClose;`)() as (
  minOfDay: number,
  second: number,
) => number | null;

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
});
