import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(resolve(process.cwd(), "dashboard/team2trading-dashboard.html"), "utf8");
const source = html.split("/*LINE_TONE_START*/")[1]?.split("/*LINE_TONE_END*/")[0] ?? "";
const { lineTone } = new Function(`${source}; return { lineTone };`)() as {
  lineTone: (breakDir: string | null, firstOpen: number, lastClose: number) => "up" | "down";
};

describe("line chart colour", () => {
  it("is red for a short break even when the day is up", () => {
    expect(lineTone("SHORT", 100, 105)).toBe("down");
  });
  it("is green for a long break even when the day is down", () => {
    expect(lineTone("LONG", 100, 95)).toBe("up");
  });
  it("follows the day's direction when there is no break yet", () => {
    expect(lineTone(null, 100, 105)).toBe("up");
    expect(lineTone(null, 100, 95)).toBe("down");
  });
});
