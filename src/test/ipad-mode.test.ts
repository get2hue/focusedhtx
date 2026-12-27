import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isIpadDevice, readIpadChoice, writeIpadChoice } from "@/lib/ipad-mode";

const html = readFileSync("dashboard/team2trading-dashboard.html", "utf8");
const block = html.slice(html.indexOf("/*IPAD_START*/"), html.indexOf("/*IPAD_END*/"));
const dashIsIpad = new Function(`${block}; return isIpadDevice;`)() as (ua: string, platform: string, touch: number) => boolean;

const IPAD_OLD = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15";
const cases: [string, string, number, boolean][] = [
  [IPAD_OLD, "iPad", 5, true],
  [MAC_UA, "MacIntel", 5, true], // iPadOS Safari in its default desktop-site mode
  [MAC_UA, "MacIntel", 0, false], // a real Mac
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130", "Win32", 10, false], // a touch laptop
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", "iPhone", 5, false],
];

describe("iPad layout switch", () => {
  it("shows only on an iPad, on React pages and on Focused alike", () => {
    for (const [ua, platform, touch, want] of cases) {
      expect(isIpadDevice(ua, platform, touch)).toBe(want);
      expect(dashIsIpad(ua, platform, touch)).toBe(want);
    }
  });
  it("is off until chosen and keeps the other saved settings", () => {
    expect(readIpadChoice(null)).toBe(false);
    expect(readIpadChoice("not json")).toBe(false);
    const saved = writeIpadChoice(JSON.stringify({ theme: "dark", watchlist: ["SPY"] }), true);
    expect(readIpadChoice(saved)).toBe(true);
    expect(JSON.parse(saved)).toMatchObject({ theme: "dark", watchlist: ["SPY"], ipad: true });
    expect(readIpadChoice(writeIpadChoice(saved, false))).toBe(false);
  });
});
