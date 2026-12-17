import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("src/routes/_authenticated/foelydpot.tsx", "utf8");

describe("Combined mirror starts off every visit", () => {
  it("starts with no mirrored tickers and never restores or saves mirrors", () => {
    expect(page).toContain("const [mirror, setMirror] = useState<string[]>([])");
    expect(page).not.toMatch(/read\(MIRROR_KEY\)|save\(MIRROR_KEY/);
    expect(page).not.toContain('"foelydpot.mirror"');
  });
  it("toggles only the selected ticker independently", () => {
    const body = page.match(/setMirror\(\(on\) => (.+?)\), \[\]\);/)?.[1];
    expect(body).toBeDefined();
    // Execute the actual handler expression after removing its typed context.
    const toggle = new Function("on", "name", `return ${body}`) as (on: string[], name: string) => string[];
    expect(toggle([], "SPY")).toEqual(["SPY"]);
    expect(toggle(["SPY"], "QQQ")).toEqual(["SPY", "QQQ"]);
    expect(toggle(["SPY", "QQQ"], "SPY")).toEqual(["QQQ"]);
  });
});
